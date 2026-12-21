import { expect, test } from 'vite-plus/test';
import { duplicateCandidate } from '@tupa/schemas/entities';
import type { CloudRecord } from '@tupa/schemas';
import { fixture } from '../runtime/test-installation';

async function pair() {
  const { platform, app, client } = await fixture();
  const first = await client.create('tupa.person', { name: 'Sam' });
  const second = await client.create('tupa.person', { name: 'ＳＡＭ' });
  const headers = {
    Authorization: 'Bearer ' + client.credentials.accessToken,
    'Content-Type': 'application/json',
  };
  const path = '/v1/entities/' + first.id + '/duplicates';
  const list = await app.request(path, { headers });
  expect(list.status).toBe(200);
  const { items } = (await list.json()) as { items: unknown[] };
  const { revision, otherRevision, otherId } = duplicateCandidate.parse(items[0]);
  const confirm = () =>
    app.request(path, {
      method: 'POST',
      headers,
      body: JSON.stringify({ revision, otherRevision, otherId, confirm: true }),
    });
  const revoke = () => app.request(path + '/' + otherId, { method: 'DELETE', headers });
  return { platform, client, first, second, confirm, revoke };
}

test('simultaneous confirmations create one symmetric relation and a single change', async () => {
  const { confirm, platform } = await pair();
  const results = await Promise.all([confirm(), confirm()]);
  expect(results.map((r) => r.status)).toEqual([200, 200]);
  const edges = await Promise.all(results.map((r) => r.json() as Promise<CloudRecord>));
  expect(edges[0]).toEqual(edges[1]);
  expect(
    await platform.db.all(
      "SELECT 1 AS n FROM changes WHERE json_extract(doc,'$.type')='tupa.relation'",
    ),
  ).toEqual([{ n: 1 }]);
});

test('an endpoint edit between validation and insertion invalidates the review', async () => {
  const { confirm, platform, client, second } = await pair();
  const run = platform.db.run.bind(platform.db);
  let raced = false;
  platform.db.run = async (sql, ...args) => {
    if (!raced && sql.startsWith('INSERT INTO records') && args[0] === 'tupa.relation') {
      raced = true;
      await client.update(second.id, { name: 'Sam Lee' });
    }
    return run(sql, ...args);
  };
  const result = await confirm();
  expect(raced).toBe(true);
  expect(result.status).toBe(409);
  expect(await platform.db.all("SELECT id FROM records WHERE type='tupa.relation'")).toEqual([]);
});

test('concurrent undo and later reconfirmation each append one decision', async () => {
  const { confirm, revoke, platform } = await pair();
  expect((await confirm()).status).toBe(200);
  const run = platform.db.run.bind(platform.db);
  for (const action of [revoke, confirm]) {
    const gate = Promise.withResolvers<void>();
    let pending = false;
    platform.db.run = async (sql, ...args) => {
      if (sql.startsWith('UPDATE records SET')) {
        if (pending) gate.resolve();
        else {
          pending = true;
          await gate.promise;
        }
      }
      return run(sql, ...args);
    };
    const results = await Promise.all([action(), action()]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(await results[0]!.json()).toEqual(await results[1]!.json());
  }
  expect(
    await platform.db.all(
      "SELECT json_extract(doc,'$.deleted') AS deleted FROM changes WHERE json_extract(doc,'$.type')='tupa.relation' ORDER BY seq",
    ),
  ).toEqual([{ deleted: 0 }, { deleted: 1 }, { deleted: 0 }]);
});
