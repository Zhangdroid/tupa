import { expect, it } from 'vite-plus/test';
import { fixture } from '../runtime/test-installation';

it('discovers trips and reads each itinerary without changing the selected zone', async () => {
  const { client } = await fixture();
  const personal = client.credentials.zoneId;
  const first = await client.createZone('First');
  const second = await client.createZone('Second');
  for (const zone of [first, second]) {
    client.credentials.zoneId = zone.id;
    await client.create('tupa.trip', { title: zone.name });
    await client.create('tupa.task', { title: zone.name });
  }
  client.credentials.zoneId = personal!;
  const page = await client.ownedRecords('tupa.trip', { limit: 1 });
  const next = await client.ownedRecords('tupa.trip', { after: page.next!, limit: 1 });
  expect(next.next).toBeNull();
  const trips = [...page.items, ...next.items];
  expect(trips.map((r) => r.zoneId).sort()).toEqual([first.id, second.id].sort());
  await Promise.all(
    trips.map(async (trip) => {
      const result = await client.zoneRecords(trip.zoneId, { type: 'tupa.task' });
      expect(result.items.map((r) => r.payload.title)).toEqual([trip.payload.title]);
    }),
  );
  expect(client.credentials.zoneId).toBe(personal);
  const invite = await client.share(first.id, 'Guest');
  expect((await client.shares()).items[0]).toMatchObject({
    id: invite.id,
    zoneId: first.id,
    state: 'invited',
    role: 'view',
  });
});
