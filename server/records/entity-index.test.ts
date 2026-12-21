import { expect, test } from 'vite-plus/test';
import { fixture } from '../runtime/test-installation';
import type { Statement } from '../core/platform';

test('sparse fixture compares candidate records with stable review identities', async () => {
  const {
    client,
    platform: { db },
  } = await fixture();
  const labels = 1024;
  const first = await client.create('tupa.person', { name: 'Sample 0' });
  const statements: Statement[] = [];
  const key = (i: number) => '0195da02-8dc0-7fab-8691-' + String(i).padStart(12, '0');
  for (let i = 1; i < labels; i++) {
    const record = {
      ...first,
      id: key(i),
      payload: { name: 'Sample ' + (i === labels - 1 ? 0 : i) },
    };
    statements.push([
      'INSERT INTO records(zone,id,type,doc,op,stamp,occurred,deleted,search) VALUES(?,?,?,?,?,?,?,0,?)',
      first.zoneId,
      record.id,
      record.type,
      JSON.stringify(record),
      key(i + labels),
      record.updatedAt,
      record.createdAt,
      record.payload.name,
    ]);
  }
  await db.batch(statements);
  async function scan() {
    const start = performance.now();
    let after: string | undefined,
      requests = 0,
      scanned = 0;
    const matches = [];
    do {
      const page = await client.previewDuplicates({
        type: 'tupa.person',
        ...(after ? { after } : {}),
      });
      matches.push(...page.items);
      scanned += page.scanned;
      after = page.next;
      requests++;
    } while (after);
    return { matches, requests, scanned, ms: Math.round(performance.now() - start) };
  }
  const firstScan = await scan();
  const warm = await scan();
  console.log({ coldMs: firstScan.ms, warmMs: warm.ms });
  expect(firstScan).toMatchObject({ requests: 16, scanned: 1 });
  expect(warm).toMatchObject({ requests: 1, scanned: 1, matches: firstScan.matches });
  expect(await db.all('SELECT id FROM entity_key_jobs')).toEqual([]);
  expect(await db.all('SELECT value FROM entity_keys WHERE length(value)<>64')).toEqual([]);
  expect(firstScan.matches).toHaveLength(1);
}, 120000);

test('concurrent builds cannot resurrect replaced keys or publish a mixed page', async () => {
  const {
    client,
    platform: { db },
  } = await fixture();
  const person = await client.create('tupa.person', { name: 'Alpha' });
  await client.create('tupa.person', { name: 'Alpha' });
  const batch = db.batch.bind(db);
  let changed = false;
  db.batch = async (statements) => {
    if (!changed && statements[0]?.[0].includes('INSERT INTO entity_keys')) {
      changed = true;
      await client.update(person.id, { name: 'Beta' });
    }
    return batch(statements);
  };
  const query = () => client.previewDuplicates({ type: 'tupa.person' });
  await expect(query()).rejects.toMatchObject({ status: 409 });
  expect(await db.all('SELECT id FROM entity_keys WHERE id=?', person.id)).toEqual([]);
  const results = await Promise.all([query(), query()]);
  expect(results[0]).toEqual(results[1]);
  expect(results[0]?.items).toEqual([]);
  expect(await db.all('SELECT id FROM entity_keys')).toHaveLength(2);
  await client.delete(person.id);
  expect(await db.all('SELECT id FROM entity_keys WHERE id=?', person.id)).toEqual([]);
});
