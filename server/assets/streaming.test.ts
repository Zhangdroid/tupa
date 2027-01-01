import { serve } from '@hono/node-server';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { expect, it, vi } from 'vite-plus/test';
import {
  assetCapabilities,
  downloadAsset,
  uploadAsset,
} from '../../packages/typescript/sdk/src/large-assets';
import { fixture } from '../runtime/test-installation';
import { maxBytes, partSize } from './limits';
import { digest } from '../core/platform';
import { processJobs } from '../memory/jobs';

it('resumes a large file over HTTP, verifies all bytes and avoids full-buffer media reads', async () => {
  const metadata = vi.fn(async () => ({}));
  const { client, platform, app } = await fixture({
    version: 1,
    media: {
      metadata,
      async frames() {
        return [];
      },
      async audio() {
        return undefined;
      },
    },
  });
  const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('no_listener');
    const endpoint = {
      origin: 'http://127.0.0.1:' + address.port,
      zoneId: client.credentials.zoneId!,
      token: client.credentials.accessToken,
    };
    expect(await assetCapabilities(endpoint)).toMatchObject({
      directMaxBytes: maxBytes,
      partSize,
      streaming: true,
      range: true,
    });
    const block = new Uint8Array(partSize).fill(37),
      tail = new Uint8Array([4, 5, 6]);
    const checksum = createHash('sha256');
    for (let i = 0; i < 8; i++) checksum.update(block);
    const hash = checksum.update(tail).digest('hex');
    const info = { hash, size: maxBytes + tail.length };
    const reads: number[] = [];
    async function read(start: number, end: number) {
      expect(end - start).toBeLessThanOrEqual(partSize);
      reads.push(start);
      return start === maxBytes ? tail.buffer : block.buffer;
    }
    const disconnected = {
      ...endpoint,
      fetch: async (url: RequestInfo | URL, init?: RequestInit) => {
        const response = await fetch(url, init);
        if (init?.method === 'PUT') {
          await response.body?.cancel();
          throw Error('lost_part_response');
        }
        return response;
      },
    };
    await expect(uploadAsset(disconnected, info, read)).rejects.toThrow('lost_part_response');
    expect(await uploadAsset(endpoint, info, read)).toEqual(info);
    expect(reads).toEqual(Array.from({ length: 9 }, (_, i) => i * partSize));
    expect(await uploadAsset(endpoint, info, read)).toEqual(info);
    expect(reads).toHaveLength(9);
    const get = vi.spyOn(platform.storage, 'get');
    await client.create('tupa.photo', { assetId: hash, title: 'Large image' });
    expect(await processJobs(platform, 1)).toEqual({ processed: 1, failed: 0 });
    expect(metadata).not.toHaveBeenCalled();
    expect((await client.searchMemory({ q: 'Large image' })).items[0]).toMatchObject({
      partial: true,
      metadata: { skipped: 'large_asset' },
    });
    const received = createHash('sha256');
    let offset = 0;
    const write = async (bytes: Uint8Array, position: number) => {
      expect(position).toBe(offset);
      expect(bytes.byteLength).toBeLessThanOrEqual(partSize);
      received.update(bytes);
      offset += bytes.length;
    };
    await expect(
      downloadAsset(endpoint, info, async (bytes, position) => {
        await write(bytes, position);
        if (offset >= partSize) throw Error('disk_interrupted');
      }),
    ).rejects.toThrow('disk_interrupted');
    expect(offset).toBeLessThan(info.size);
    expect(await downloadAsset(endpoint, info, write, offset)).toBe(info.size);
    expect(received.digest('hex')).toBe(hash);
    expect(get).not.toHaveBeenCalled();
    expect(await platform.db.all('SELECT 1 FROM asset_parts')).toEqual([]);
    expect(await platform.db.all('SELECT 1 FROM asset_objects')).toHaveLength(1);
  } finally {
    server.close();
    if ('closeAllConnections' in server) server.closeAllConnections();
    await once(server, 'close');
  }
}, 30000);

it('authenticates range requests and rejects invalid intervals or a corrupt stored body', async () => {
  const { app, client, platform, post } = await fixture();
  const bytes = new TextEncoder().encode('0123456789');
  const hash = await digest(bytes.buffer);
  await client.upload(hash, bytes.buffer);
  const path = '/v1/assets/' + hash;
  const headers = { Authorization: 'Bearer ' + client.credentials.accessToken };
  const request = (range: string) => app.request(path, { headers: { ...headers, Range: range } });
  expect((await app.request(path, { headers: { Range: 'bytes=0-2' } })).status).toBe(401);
  for (const [range, text] of [
    ['bytes=3-5', '345'],
    ['bytes=-3', '789'],
    ['bytes=7-', '789'],
    ['bytes=8-40', '89'],
  ] as const) {
    const result = await request(range);
    expect(result.status).toBe(206);
    expect(result.headers.get('accept-ranges')).toBe('bytes');
    expect(await result.text()).toBe(text);
  }
  const link = (await post('assets/' + hash + '/downloads', {})) as unknown as { url: string };
  expect(await (await app.request(link.url, { headers: { Range: 'bytes=0-0' } })).text()).toBe('0');
  for (const range of [
    'bytes=-0',
    'bytes=12-',
    'bytes=4-3',
    'bytes=1-2,4-6',
    'bytes=-',
    'bytes=1e2-',
  ]) {
    const response = await request(range);
    expect(response.status).toBe(416);
    expect(response.headers.get('content-range')).toBe('bytes */10');
  }
  const [row] = await platform.db.all<{ storage_key: string }>(
    'SELECT storage_key FROM blobs WHERE hash=?',
    hash,
  );
  await platform.storage.put(row!.storage_key, new TextEncoder().encode('012345678X').buffer);
  // Corruption outside the requested interval still invalidates the response.
  expect((await request('bytes=0-2')).status).toBe(500);
});

it('does not publish an invalid final digest or accept a mismatched part header', async () => {
  const { app, client, platform, post } = await fixture();
  const hash = await digest('good');
  const { id } = await post('assets/uploads', { hash, size: 4 });
  const headers = { Authorization: 'Bearer ' + client.credentials.accessToken };
  const path = '/v1/assets/uploads/' + id;
  const put = (declared: string) =>
    app.request(path + '/parts/1', {
      method: 'PUT',
      headers: { ...headers, 'X-Part-SHA256': declared },
      body: 'oops',
    });
  expect((await put(hash)).status).toBe(422);
  expect(await platform.db.all('SELECT 1 FROM asset_parts')).toEqual([]);
  expect((await put(await digest('oops'))).status).toBe(200);
  expect((await app.request(path + '/complete', { method: 'POST', headers })).status).toBe(422);
  expect(await platform.db.all('SELECT 1 FROM blobs')).toEqual([]);
  await app.request(path, { method: 'DELETE', headers });
  expect(await platform.db.all('SELECT 1 FROM asset_objects')).toEqual([]);
});
