import { expect, it } from 'vite-plus/test';
import { TupaClient } from '@tupa/sdk';
import type { Arg } from '../core/platform';
import { fixture } from '../runtime/test-installation';

async function pair() {
  const { platform, client, transport } = await fixture();
  const { id: zoneId } = await client.createZone('Trip');
  const trip = new TupaClient(
    platform.origin,
    { accessToken: client.credentials.accessToken, zoneId },
    transport,
  );
  async function person(api: TupaClient, name: string) {
    const p = await api.create('tupa.person', { name });
    const c = await api.create('tupa.contact', { name, email: 'lin@example.test' });
    await api.create('tupa.relation', {
      from: c.id,
      to: p.id,
      kind: 'tupa.entity.v1.identity',
      origin: 'manual',
    });
    return { zoneId: p.zoneId, personId: p.id };
  }
  const a = await person(client, 'Lin');
  const b = await person(trip, 'LIN');
  const selected = { ...a, zoneIds: [a.zoneId, b.zoneId] };
  return { client, platform, trip, a, b, selected, person };
}

it('preserves separate source graphs and removes a mistaken match without mutating records', async () => {
  const { client, platform, trip, b, selected } = await pair();
  const note = await trip.create('tupa.note', { title: 'Hotel', content: 'private body' });
  await trip.create('tupa.relation', {
    from: note.id,
    to: b.personId,
    kind: 'tupa.entity.v1.mentions',
    origin: 'manual',
  });
  const seq = () => platform.db.all('SELECT max(seq) AS seq FROM changes');
  const before = await seq();
  const graph = await client.personGraph(selected);
  expect(graph.members).toHaveLength(2);
  expect(graph.members[1]?.graph.items.some((i) => i.record.id === note.id)).toBe(true);
  expect(JSON.stringify(graph)).not.toMatch(/private body|lin@example/);
  await client.isolatePerson({ ...b, isolated: true });
  expect((await client.personGraph(selected)).members).toHaveLength(1);
  expect((await client.personGraph({ ...selected, ...b })).isolated).toBe(true);
  await client.isolatePerson({ ...b, isolated: false });
  expect((await client.personGraph(selected)).members).toHaveLength(2);
  expect(await seq()).toEqual(before);
});

it('rejects concurrent changes to a selected zone even if its identity still matches', async () => {
  const { client, platform, trip, selected } = await pair();
  const db = platform.db;
  const all = db.all.bind(db);
  let checks = 0;
  db.all = async <T>(sql: string, ...args: Arg[]) => {
    if (sql.includes('SELECT z.id,coalesce') && ++checks === 2)
      await trip.create('tupa.note', { title: 'Updated', content: '' });
    return all<T>(sql, ...args);
  };
  await expect(client.personGraph(selected)).rejects.toMatchObject({ status: 409 });
});
it('refuses a shared email address with ambiguous live identities', async () => {
  const { client, trip, person, selected } = await pair();
  await person(trip, 'Lin');
  expect((await client.personGraph(selected)).members).toHaveLength(1);
});
