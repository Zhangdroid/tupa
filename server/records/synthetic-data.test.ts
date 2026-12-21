import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vite-plus/test';
import type { Mutation } from '@tupa/schemas';
import { inspectZone } from '@tupa/schemas/integrity';
import { fixture } from '../runtime/test-installation';

it('replays generated sync requests twice with real validation, history and relationships', async () => {
  const { client } = await fixture();
  const dir = mkdtempSync(join(tmpdir(), 'tupa-synthetic-'));
  try {
    const out = join(dir, 'sync');
    const cli = fileURLToPath(new URL('../../scripts/verify/synthetic-data.mjs', import.meta.url));
    execFileSync(process.execPath, [cli, out, '--groups', '3', '--format', 'sync']);
    const requests = readFileSync(join(out, 'sync.ndjson'), 'utf8')
      .trimEnd()
      .split('\n')
      .map((line) => (JSON.parse(line) as { operations: Mutation[] }).operations);
    for (const operations of requests) await client.push(operations);
    const feed = await client.pull(0, 100);
    const rows = feed.items.map((change) => change.record);
    expect(rows).toHaveLength(76);
    expect(inspectZone(rows).findings).toEqual([]);
    for (const operations of requests) await client.push(operations);
    expect((await client.pull(feed.cursor)).items).toEqual([]);
    const author = rows.find((row) => row.type === 'tupa.person')!;
    expect((await client.related(author.id)).items).toHaveLength(3);
    expect((await client.duplicateCandidates(author.id)).items).toMatchObject([{ basis: 'alias' }]);
    const day = await client.timelineHistory({ axis: 'day', type: 'tupa.visit' });
    expect(day.items).toHaveLength(3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
