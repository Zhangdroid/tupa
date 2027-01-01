import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it } from 'vite-plus/test';
import { fixture } from '../../../../server/runtime/test-installation';
import { exportAccount } from './account-archive';
import { assetHash } from './assets';
import { zip } from './zip';

const root = mkdtempSync(join(tmpdir(), 'tupa-export-'));
afterEach(() => rmSync(root, { recursive: true, force: true }));

it('exports every space so that the archive command can check it', async () => {
  const { client } = await fixture();
  const file = new TextEncoder().encode('a photo').buffer;
  const hash = await assetHash(file);
  await client.upload(hash, file);
  // More than one page of the feed.
  const ids: string[] = [];
  for (let index = 0; index < 60; index++) {
    const { id } = await client.create('app.reading.item', { title: `Book ${index} 书` });
    ids.push(id);
  }

  const { file: archive, missing } = await exportAccount(client, new Date('2026-12-21T12:00:00Z'));
  expect(missing).toBe(0);
  const path = join(root, 'tupa.zip');
  writeFileSync(path, Buffer.from(await archive.arrayBuffer()));
  // Another program reads it, so the format is right and not only the same as ours.
  execFileSync('python3', ['-I', '-m', 'zipfile', '-e', path, join(root, 'out')]);

  const zones = readdirSync(join(root, 'out/zones'));
  expect(zones).toHaveLength(1);
  const folder = join(root, 'out/zones', zones[0]!);
  const check = fileURLToPath(new URL('../../../../scripts/ops/archive.mjs', import.meta.url));
  execFileSync(process.execPath, [check, 'verify', folder]);
  const lines = readFileSync(join(folder, 'records.ndjson'), 'utf8').trim().split('\n');
  expect(lines.map((line) => (JSON.parse(line) as { id: string }).id).sort()).toEqual(ids.sort());
  expect(readFileSync(join(folder, 'assets', hash), 'utf8')).toBe('a photo');
});

it('leaves out a file that the server lost, says so, and keeps the rest', async () => {
  const { client, platform } = await fixture();
  const hashes = await Promise.all(
    ['kept', 'lost'].map(async (text) => {
      const file = new TextEncoder().encode(text).buffer;
      const hash = await assetHash(file);
      await client.upload(hash, file);
      return hash;
    }),
  );
  const { id } = await client.create('tupa.photo', { title: 'Lost', assetId: hashes[1]! });
  const { get } = platform.storage;
  platform.storage.get = async (key, ...rest) =>
    key.includes(hashes[1]!) ? null : get.call(platform.storage, key, ...rest);

  const { file, missing } = await exportAccount(client);
  const text = new TextDecoder('latin1').decode(await file.arrayBuffer());
  expect(missing).toBe(1);
  expect(text).toContain(`assets/${hashes[0]}`);
  expect(text).not.toContain(`assets/${hashes[1]}`);
  expect(text).toMatch(new RegExp(`${hashes[1]}[^\\]]*${id}`));
});

it('writes the checksum that ZIP asks for', async () => {
  const bytes = new DataView(await zip([{ name: 'a', data: '123456789' }]).arrayBuffer());
  // The known CRC-32 of these digits.
  expect(bytes.getUint32(14, true)).toBe(0xcbf43926);
});
