import { expect, test } from 'vite-plus/test';
import { entityGraphPage } from '@tupa/schemas/entity-graph';
import { entityLink } from '@tupa/schemas/entities';
import { fixture } from '../runtime/test-installation';
import type { Arg } from '../core/platform';

async function setup() {
  const { app, client, platform } = await fixture();
  const person = await client.create('tupa.person', { name: 'Lia' });
  const event = await client.create('tupa.event', {
    title: 'Workshop',
    start: '2026-10-20T12:00:00Z',
  });
  const link = await client.create(
    'tupa.relation',
    entityLink('attendee', event, person, { origin: 'manual' }),
  );
  const graph = (view: string) =>
    app.request('/v1/entities/' + person.id + '/' + view, {
      headers: { Authorization: 'Bearer ' + client.credentials.accessToken },
    });
  return { client, person, event, link, graph, db: platform.db };
}

test('returns the graph wire shape for a timed incoming link and for a reviewed identity', async () => {
  const { client, event, person, link } = await setup();
  const page = entityGraphPage.parse(await client.entityTimeline(person.id, { direction: 'in' }));
  expect(page.items[0]).toMatchObject({
    relationId: link.id,
    assessment: 'asserted',
    status: 'unverified',
    record: { id: event.id, label: 'Workshop', occurredAt: '2026-10-20T12:00:00.000Z' },
  });
  const peer = await client.create('tupa.person', { name: 'Lia' });
  const { revision, otherRevision, otherId } = (await client.duplicateCandidates(person.id))
    .items[0]!;
  await client.confirmDuplicate(person.id, { revision, otherRevision, otherId, confirm: true });
  const identity = entityGraphPage.parse(await client.entityIdentity(person.id));
  expect(identity.items[0]).toMatchObject({
    assessment: 'confirmed',
    status: 'current',
    record: { id: peer.id },
    review: { entityRevision: revision, otherRevision },
  });
});

for (const change of ['record', 'session'] as const) {
  test('rejects a racing ' + change + ' change before returning evidence', async () => {
    const { client, graph, db, event } = await setup();
    const all = db.all.bind(db);
    let raced = false;
    db.all = async <T>(sql: string, ...args: Arg[]) => {
      const rows = await all<T>(sql, ...args);
      if (!raced && sql.includes('WITH adjacent')) {
        raced = true;
        if (change === 'record') await client.delete(event.id);
        else await client.logout();
      }
      return rows;
    };
    const result = await graph('relations');
    expect(raced).toBe(true);
    expect(result.status).toBe(change === 'record' ? 409 : 401);
    expect(await result.text()).not.toContain('Workshop');
  });
}
