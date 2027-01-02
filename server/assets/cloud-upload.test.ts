import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vite-plus/test';
import { uploadAsset } from '../../packages/shared/sdk/src/large-assets';
import { fixture } from '../runtime/test-installation';
import { localFiles } from '../storage/local';
import { partSize } from './limits';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

it('resumes native assembly without re-uploading and verifies only the requested video blocks', async () => {
  const root = mkdtempSync(join(tmpdir(), 'tupa-film-'));
  try {
    const { storage } = localFiles(root);
    const disk = storage.streams!;
    delete storage.streams;
    const range = vi.spyOn(storage, 'range');
    const data = new Uint8Array(partSize).fill(61);
    const tail = new Uint8Array([51, 33]);
    const hash = createHash('sha256');
    for (let i = 0; i < 16; i++) hash.update(data);
    const spec = { size: 16 * partSize + tail.length, hash: hash.update(tail).digest('hex') };
    const sent: number[] = [];
    storage.multipart = {
      start: async () => 'upload-id',
      async part(_key, id, n, body) {
        expect(id).toBe('upload-id');
        sent.push(n);
        expect(body.length).toBe(n === 5 ? 2 : partSize * 4);
        return 'tag' + n;
      },
      async complete(key, _id, tags) {
        expect(tags).toEqual(['tag1', 'tag2', 'tag3', 'tag4', 'tag5']);
        async function* parts() {
          for (let i = 0; i < 16; i++) yield data;
          yield tail;
        }
        expect(await disk.assemble(key, parts(), spec)).toBe(true);
      },
      abort: vi.fn(),
    };
    const { client, platform, transport } = await fixture({
      version: 1,
      objects: () => ({ protocol: 'tupa.objects.v1', storage }),
    });
    const endpoint = {
      origin: client.homeOrigin,
      zoneId: client.credentials.zoneId!,
      token: client.credentials.accessToken,
      fetch: transport,
    };
    const read = vi.fn(async (start: number) =>
      start === 16 * partSize ? tail.buffer : data.buffer,
    );
    await expect(
      uploadAsset(
        {
          ...endpoint,
          fetch: async (input, init) => {
            const res = await transport(input, init);
            if (res.status === 202) {
              await res.body?.cancel();
              throw Error('lost_receipt');
            }
            return res;
          },
        },
        spec,
        read,
      ),
    ).rejects.toThrow('lost_receipt');
    expect(await platform.db.all('SELECT 1 FROM blobs')).toEqual([]);
    expect(sent).toEqual([1, 2, 3, 4]);
    expect(await uploadAsset(endpoint, spec, read)).toEqual(spec);
    expect(read).toHaveBeenCalledTimes(17);
    expect(sent).toEqual([1, 2, 3, 4, 5]);
    expect(await platform.db.all('SELECT 1 FROM asset_assemblies')).toEqual([]);
    expect(
      await platform.db.all(
        'SELECT expires,pending FROM asset_objects WHERE key IN (SELECT storage_key FROM blobs)',
      ),
    ).toEqual([{ expires: 0, pending: 0 }]);
    const link = await client.assetLink(endpoint.zoneId, spec.hash);
    const get = () => transport(link + '?play=video/mp4', { headers: { range: 'bytes=-2' } });
    const res = await get();
    expect(res.status).toBe(206);
    expect(res.headers.get('content-type')).toBe('video/mp4');
    expect(await res.text()).toBe('3!');
    expect(range.mock.calls[0]!.slice(1, 4)).toEqual([spec.size, 16 * partSize, spec.size]);
    await platform.db.run("UPDATE asset_blocks SET digest='bad' WHERE part=17");
    expect((await get()).status).toBe(500);
    expect(
      (await transport(link + '?play=text/html', { headers: { range: 'bytes=1-2' } })).headers.get(
        'content-disposition',
      ),
    ).toBe('attachment');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 90000);
