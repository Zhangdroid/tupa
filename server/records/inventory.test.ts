import { TupaClient } from '@tupa/sdk';
import { expect, it } from 'vite-plus/test';
import { fixture } from '../runtime/test-installation';

const file = new TextEncoder().encode('%PDF-1.7 a booking');
const hash = async (data: Uint8Array<ArrayBuffer>) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');

async function filled() {
  const world = await fixture();
  const { client } = world;
  const personal = client.credentials.zoneId!;
  const trip = await client.createZone('Lisbon');
  client.credentials.zoneId = trip.id;
  const header = await client.create('tupa.trip', { title: 'Lisbon' });
  const flight = await client.create('tupa.event', {
    title: 'Flight',
    start: '2026-05-01T10:00:00Z',
  });
  await client.create('tupa.relation', {
    from: header.id,
    to: flight.id,
    kind: 'contains',
    origin: 'manual',
  });
  client.credentials.zoneId = personal;
  const assetId = await hash(file);
  await client.upload(assetId, file.buffer);
  const pdf = await client.create('tupa.file', {
    title: 'Booking.pdf',
    assetId,
    mime: 'application/pdf',
    occurredAt: '2026-01-02T00:00:00Z',
  });
  const note = await client.create('tupa.note', {
    title: 'Packing list',
    content: 'Umbrella',
    occurredAt: '2026-01-01T00:00:00Z',
  });
  const gone = await client.create('tupa.note', { title: 'Gone', content: '' });
  await client.delete(gone.id);
  return { ...world, personal, trip, header, flight, pdf, note };
}

it('counts what every zone holds and names the record that stands for the whole', async () => {
  const { client, personal, trip, header } = await filled();
  await client.share(trip.id, 'Mia', 'edit');
  const { zones, quota } = await client.inventory();
  expect(quota).toBeGreaterThan(0);
  const home = zones.find(({ id }) => id === personal);
  expect(home).toMatchObject({ personal: true, header: null, files: 1, bytes: file.length });
  expect(home?.types).toEqual([
    { type: 'tupa.file', count: 1 },
    { type: 'tupa.note', count: 1 },
  ]);
  expect(home?.people).toEqual([]);
  const lisbon = zones.find(({ id }) => id === trip.id);
  expect(lisbon).toMatchObject({ personal: false, header: { id: header.id }, files: 0, bytes: 0 });
  expect(lisbon?.types.map(({ count }) => count)).toEqual([1, 1, 1]);
  expect(lisbon?.people).toMatchObject([{ name: 'Mia', role: 'edit', state: 'invited' }]);
  expect(Math.abs(Date.now() - lisbon!.changedAt!)).toBeLessThan(60_000);
});

it('lists a trip as one thing, and everything inside it on request', async () => {
  const { client, trip, header, flight, pdf, note } = await filled();
  const ids = async (query: Parameters<typeof client.inventoryRecords>[0]) =>
    (await client.inventoryRecords(query)).items.map(({ record }) => record.id);
  // The trip was added today, so it is newer than what happened in January.
  expect(await ids({})).toEqual([header.id, pdf.id, note.id]);
  expect(await ids({ view: 'entries' })).toHaveLength(5);
  expect(await ids({ view: 'entries', types: ['tupa.event'] })).toEqual([flight.id]);
  expect(await ids({ view: 'entries', within: [{ zoneId: trip.id }] })).toHaveLength(3);
  expect(await ids({ within: [{ zoneId: trip.id }, { types: ['tupa.note'] }] })).toEqual([
    header.id,
    note.id,
  ]);
  expect(await ids({ within: [{ zoneId: note.zoneId, ids: [note.id] }] })).toEqual([note.id]);
  expect(await ids({ q: 'UMBRELLA' })).toEqual([note.id]);
  expect(await ids({ shared: true })).toEqual([]);
  await client.share(trip.id, 'Mia');
  expect(await ids({ shared: true })).toEqual([header.id]);
  const [, second] = (await client.inventoryRecords()).items;
  expect(second).toMatchObject({ bytes: file.length, occurred: '2026-01-02T00:00:00.000Z' });
  expect(new Uint8Array(await client.zoneFile(pdf.zoneId, pdf.payload.assetId as string))).toEqual(
    file,
  );
});

it('pages through ties without losing or repeating a record', async () => {
  const { client } = await fixture();
  const at = '2026-01-01T00:00:00Z';
  for (let i = 0; i < 5; i++)
    await client.create('tupa.note', { title: `${i}`, content: '', occurredAt: at });
  const seen: string[] = [];
  let after: Awaited<ReturnType<typeof client.inventoryRecords>>['next'] | undefined;
  do {
    const page = await client.inventoryRecords({ limit: 2, ...(after ? { after } : {}) });
    seen.push(...page.items.map(({ record }) => record.payload.title as string));
    after = page.next;
  } while (after);
  expect(seen).toEqual(['4', '3', '2', '1', '0']);
});

it('answers only the owner, and only about their own zones', async () => {
  const { client, app, trip, post } = await filled();
  const { token } = await post('me/tokens', { label: 'Script', scope: 'read' });
  for (const [path, method] of [
    ['data', 'GET'],
    ['data/records', 'POST'],
  ] as const) {
    const response = await app.request(`/v1/me/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(method === 'POST' ? { body: '{}' } : {}),
    });
    expect(response.status).toBeGreaterThanOrEqual(401);
  }
  await client.register('other@example.test', 'only a disposable fixture');
  expect((await client.inventory()).zones).toHaveLength(1);
  expect(
    (await client.inventoryRecords({ view: 'entries', within: [{ zoneId: trip.id }] })).items,
  ).toEqual([]);
});

it('names members and open invitation links until they end', async () => {
  const { client, transport, trip, header } = await filled();
  const { id, link } = await client.invite(trip.id, {
    label: 'Lisbon in May',
    app: 'trip',
    recordId: header.id,
  });
  const people = async () =>
    (await client.inventory()).zones.find((zone) => zone.id === trip.id)?.people;
  const shared = async () => {
    const { items } = await client.inventoryRecords({ view: 'things', shared: true });
    return items.map(({ record }) => record.id);
  };
  expect(await people()).toMatchObject([{ name: 'Lisbon in May', role: 'edit', state: 'link' }]);
  expect(await shared()).toEqual([header.id]);
  expect(JSON.stringify(await client.inventory())).not.toContain(link.split('#')[1]);

  const mia = new TupaClient('https://example.test', undefined, transport);
  await mia.register('mia@example.test', 'only a disposable fixture');
  await mia.join(link.split('#')[1]!);
  await client.revokeInvite(trip.id, id);
  expect(await people()).toMatchObject([{ role: 'edit', state: 'active', expiresAt: null }]);
  expect(await shared()).toEqual([header.id]);
  // The page is about one's own things, so a joined zone is not among them.
  expect((await mia.inventory()).zones.map((zone) => zone.id)).not.toContain(trip.id);
  await client.removeMember(trip.id, (await client.members(trip.id)).items.at(-1)!.id);
  expect(await people()).toEqual([]);
  expect(await shared()).toEqual([]);
});
