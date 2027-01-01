import type { CloudRecord } from '@tupa/schemas';
import { assetHash } from './assets';
import { CloudError, type TupaClient } from './index';
import { zip, type ZipEntry } from './zip';

const about = `This is everything that was in your Tupa account.

zones.json names your spaces. Each folder in zones is one of them:

  records.ndjson  one record on each line, as JSON. Deleted ones are marked.
  assets          your original files, named by their SHA-256.
  manifest.json   the number of records and the checksums.

Each folder is a Tupa archive. It can be checked and restored to another server
with the archive command: https://github.com/Zhangdroid/tupa/blob/main/docs/operate/cloud-archive.md

If there is a missing.json, the server could not give the files it names. Everything else is here.

The files are not encrypted, so keep them in a private place.
`;

/** The server has no such file, or not the one it names. Asking again changes nothing. */
const isGone = (error: unknown) =>
  error instanceof CloudError &&
  ([400, 404, 410].includes(error.status) || error.message === 'asset_corrupt');

/**
 * Everything in an account as one ZIP file, with a folder in the archive format for each space.
 * `scripts/ops/archive.mjs` checks and restores such a folder. A file that is gone or broken is no
 * reason to keep all the others back. It is left out and named in `missing`.
 */
export async function exportAccount(client: TupaClient, now = new Date()) {
  const missing: { zoneId: string; hash: string; records: string[] }[] = [];
  const { items: zones } = await client.zones();
  const entries: ZipEntry[] = [
    { name: 'README.txt', data: about },
    { name: 'zones.json', data: json(zones.map(({ id, name }) => ({ id, name }))) },
  ];
  for (const { id } of zones) {
    const reader = client.zoneReader(id);
    // The feed tells a record again for every change, and the last one counts.
    const records = new Map<string, CloudRecord>();
    let cursor = 0;
    for (let more = true; more;) {
      const page = await reader.pull(cursor);
      for (const { record } of page.items) records.set(record.id, record);
      more = page.hasMore;
      if (more && page.cursor <= cursor) throw Error('invalid_cursor');
      cursor = page.cursor;
    }
    const listed: { hash: string; size: number }[] = [];
    let after: string | undefined;
    do {
      const page = await reader.assets(after);
      listed.push(...page.items.map(({ hash, size }) => ({ hash, size })));
      after = page.next;
    } while (after);
    if (!records.size && !listed.length) continue;

    const assets: typeof listed = [];
    const files: ZipEntry[] = [];
    for (const { hash, size } of listed) {
      const data = await reader.download(hash).catch((error: unknown) => {
        if (isGone(error)) return undefined;
        throw error;
      });
      if (data?.byteLength === size && (await assetHash(data)) === hash) {
        assets.push({ hash, size });
        files.push({ name: `zones/${id}/assets/${hash}`, data });
      } else {
        const of = [...records.values()].filter(({ payload }) => payload.assetId === hash);
        missing.push({ zoneId: id, hash, records: of.map((record) => record.id) });
      }
    }

    const lines = [...records.values()].map((record) => JSON.stringify(record) + '\n').join('');
    const manifest = {
      format: 'tupa.cloud.archive',
      version: 1,
      exportedAt: now.toISOString(),
      zoneId: id,
      cursor,
      records: { count: records.size, sha256: await assetHash(bytes(lines)) },
      assets,
    };
    entries.push(
      { name: `zones/${id}/records.ndjson`, data: lines },
      { name: `zones/${id}/manifest.json`, data: json(manifest) },
      { name: `zones/${id}/assets/` },
      ...files,
    );
  }
  if (missing.length) entries.push({ name: 'missing.json', data: json(missing) });
  return { file: zip(entries, now), missing: missing.length };
}

const bytes = (text: string) => new TextEncoder().encode(text).buffer;
const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n';
