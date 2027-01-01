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
  // The order of the words does not matter, but all of them do.
  const { title } = note.payload as { title: string };
  expect(await ids({ q: `umbrella ${title}` })).toEqual([note.id]);
  expect(await ids({ q: 'umbrella elephant' })).toEqual([]);
  const january = { from: '2026-01-01T00:00:00Z', to: '2026-02-01T00:00:00Z' };
  expect(await ids({ q: 'january', also: { during: [january] } })).toEqual([pdf.id, note.id]);
  expect(await ids({ q: 'january', also: { during: [january], types: ['tupa.note'] } })).toEqual([
    note.id,
  ]);
  expect(await ids({ q: 'x', also: { during: [january], q: 'umbrella' } })).toEqual([note.id]);
  // Words alone are no reason to find everything.
  expect(await ids({ q: 'elephant', also: {} })).toEqual([]);
  // A word with one slip finds what was meant, once nothing has it as it is and only when asked.
  expect(await ids({ q: 'umberlla packing' })).toEqual([]);
  expect(await client.inventoryRecords({ q: 'umberlla packing', similar: true })).toMatchObject({
    items: [{ record: { id: note.id } }],
    meant: 'umbrella packing',
  });
  expect(await ids({ q: 'umberlla elephant', similar: true })).toEqual([]);
  expect(await ids({ q: 'umberlla', similar: true, types: ['tupa.file'] })).toEqual([]);
  const right = await client.inventoryRecords({ q: 'umbrella', similar: true });
  expect(right).not.toHaveProperty('meant');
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
  // The same holds for words that were meant to be others.
  for (let i = 0; i < 3; i++)
    await client.create('tupa.note', { title: `Balcony ${i}`, content: '', occurredAt: at });
  const found: string[] = [];
  after = undefined;
  do {
    const page = await client.inventoryRecords({
      ...{ limit: 2, q: 'balcnoy', similar: true },
      ...(after ? { after } : {}),
    });
    expect(page.meant).toBe('balcony');
    found.push(...page.items.map(({ record }) => record.payload.title as string));
    after = page.next;
  } while (after);
  expect(found).toEqual(['Balcony 2', 'Balcony 1', 'Balcony 0']);
});

it('puts a name before a mention, in every alphabet and after a slip', async () => {
  const { client } = await fixture();
  const names = async (query: Parameters<typeof client.inventoryRecords>[0]) =>
    (await client.inventoryRecords({ by: 'name', ...query })).items.map(
      ({ record }) => record.payload.title,
    );
  let month = 1;
  const note = (title: string, content = '') =>
    client.create('tupa.note', { title, content, occurredAt: `2026-0${month++}-01T00:00:00Z` });
  await note('Übernachtung in Wien');
  await note('Passport');
  await note('护照');
  await note('Packing', 'passport, 护照, übernachtung');
  expect(await names({ q: 'übernachtung' })).toEqual(['Übernachtung in Wien', 'Packing']);
  expect(await names({ q: 'passport' })).toEqual(['Passport', 'Packing']);
  expect(await names({ q: '护照' })).toEqual(['护照', 'Packing']);
  expect(await names({ q: 'pasport', similar: true })).toEqual(['Passport', 'Packing']);
  // Of "passport january" only "passport" can be in a name, the rest is a time.
  const january = { from: '2026-01-01T00:00:00Z', to: '2026-12-01T00:00:00Z' };
  expect(
    await names({ q: 'passport january', also: { during: [january], q: 'passport' } }),
  ).toEqual(['Passport', 'Packing']);
  await expect(
    client.inventoryRecords({
      by: 'name',
      q: 'passport',
      after: {
        occurred: '2026-01-01T00:00:00Z',
        id: crypto.randomUUID(),
        zoneId: crypto.randomUUID(),
      },
    }),
  ).rejects.toMatchObject({ status: 400 });
});

it('lists what takes the most room first, page by page', async () => {
  const { client, pdf } = await filled();
  client.credentials.zoneId = pdf.zoneId;
  for (const size of [3, 5, 5]) {
    const data = crypto.getRandomValues(new Uint8Array(size + file.length));
    const assetId = await hash(data);
    await client.upload(assetId, data.buffer);
    await client.create('tupa.file', { title: `${size}`, assetId });
  }
  const seen: unknown[] = [];
  let after: Awaited<ReturnType<typeof client.inventoryRecords>>['next'] | undefined;
  do {
    const query = { view: 'entries', by: 'size', limit: 1 } as const;
    const page = await client.inventoryRecords({ ...query, ...(after ? { after } : {}) });
    seen.push(...page.items.map(({ record }) => record.payload.title));
    after = page.next;
  } while (after);
  expect(seen).toEqual(['5', '5', '3', 'Booking.pdf']);
});

it('finds repeated file content in the selected records before pagination', async () => {
  const { client, personal, trip, header, pdf } = await filled();
  const assetId = await hash(file);
  const second = await client.create('tupa.file', { title: 'Another receipt', assetId });
  const query = { view: 'entries', duplicates: 'records', by: 'size', limit: 1 } as const;
  const first = await client.inventoryRecords(query);
  const next = await client.inventoryRecords({ ...query, after: first.next! });
  expect(new Set([first, next].map((p) => p.items[0]?.record.id))).toEqual(
    new Set([pdf.id, second.id]),
  );
  expect(next.next).toBeNull();
  const across = { ...query, duplicates: 'zones', limit: 50 } as const;
  expect((await client.inventoryRecords(across)).items).toHaveLength(0);
  client.credentials.zoneId = trip.id;
  await client.upload(assetId, file.buffer);
  const ticket = await client.create('tupa.file', { title: 'Booking copy', assetId });
  const copies = await client.inventoryRecords({ ...across, q: 'booking', by: 'name' });
  expect(new Set(copies.items.map((i) => i.record.id))).toEqual(new Set([ticket.id, pdf.id]));
  expect(
    (await client.inventoryRecords({ ...across, within: [{ zoneId: personal }] })).items,
  ).toHaveLength(0);
  expect((await client.inventoryRecords({ ...across, view: 'things' })).items).toHaveLength(0);
  expect((await client.inventoryRecords({ ...query, q: 'another' })).items).toHaveLength(0);
  await client.delete(header.id);
  expect((await client.inventoryRecords(across)).items).toHaveLength(0);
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

it('keeps one small copy beside a photo, and lists those that have none', async () => {
  const { client, app, post, transport, personal, trip } = await filled();
  const photo = new Uint8Array(100_000).fill(7);
  const assetId = await hash(photo);
  await client.upload(assetId, photo.buffer);
  const { id } = await client.create('tupa.photo', { title: 'Tram', assetId, mime: 'image/jpeg' });
  const missing = async () =>
    (await client.inventoryRecords({ view: 'entries', thumbnail: false })).items.map(
      ({ record }) => record.id,
    );
  expect(await missing()).toEqual([id]);
  await expect(client.zoneThumbnail(personal, assetId)).rejects.toMatchObject({ status: 404 });

  const small = new Uint8Array([0xff, 0xd8, 0xff, 1]);
  await client.putThumbnail(personal, assetId, new Blob([small]));
  await client.putThumbnail(personal, assetId, new Blob([new Uint8Array([0xff, 0xd8, 0xff, 2])]));
  const kept = await client.zoneThumbnail(personal, assetId);
  expect(kept.type).toBe('image/jpeg');
  expect(new Uint8Array(await kept.arrayBuffer())).toEqual(small);
  expect(new Uint8Array(await client.download(assetId))).toEqual(photo);
  expect(await missing()).toEqual([]);
  const { items } = await client.inventoryRecords({ view: 'things', types: ['tupa.photo'] });
  expect(items[0]).toMatchObject({ bytes: photo.length, thumbnail: true });

  // No picture, one that is larger than a thumbnail, one without an original, another zone.
  const put = (zone: string, asset: string, data: Uint8Array<ArrayBuffer>) =>
    client.putThumbnail(zone, asset, new Blob([data]));
  const jpeg = (size: number) => {
    const data = new Uint8Array(size);
    data.set(small);
    return data;
  };
  await expect(put(personal, assetId, new Uint8Array(9))).rejects.toMatchObject({ status: 415 });
  await expect(put(personal, assetId, jpeg(65_537))).rejects.toMatchObject({ status: 413 });
  await expect(put(personal, await hash(file), jpeg(60))).rejects.toMatchObject({ status: 422 });
  await expect(put(trip.id, assetId, small)).rejects.toMatchObject({ status: 404 });
  const mia = new TupaClient('https://example.test', undefined, transport);
  await mia.register('mia@example.test', 'only a disposable fixture');
  await expect(mia.zoneThumbnail(personal, assetId)).rejects.toMatchObject({ status: 404 });
  const reader = await post('me/tokens', { scope: 'read', label: 'Reader' });
  const answer = await app.request(`/v1/assets/${assetId}/thumbnail`, {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + reader.token, 'X-Zone-Id': personal },
    body: small,
  });
  expect(answer.status).toBe(403);
});

it('paginates same-millisecond deletions in server order, even after a restore', async () => {
  const { client } = await fixture();
  const notes = [];
  for (const title of ['First', 'Second', 'Third']) {
    notes.push(await client.create('tupa.note', { title, content: title }));
  }
  notes.sort((a, b) => a.id.localeCompare(b.id));
  const clock = `${Date.now() + 5000}-000000-${notes[0]!.id}`;
  for (const { id } of notes.toReversed()) {
    await client.push([{ op: id, id, deleted: true, patch: {}, clock }]);
  }
  const page = await client.bin({ limit: 2 });
  expect(page.items.map(({ record }) => record.id)).toEqual(notes.slice(0, 2).map((n) => n.id));
  const after = page.next!;
  const remaining = async () =>
    (await client.bin({ after, limit: 1 })).items.map(({ record }) => record.id);
  expect(await remaining()).toEqual([notes[2]!.id]);
  expect(await client.setDeleted(after.zoneId, [page.items[1]!.record], false)).toEqual([]);
  expect(await remaining()).toEqual([notes[2]!.id]);
  const first = (await client.bin({ limit: 1 })).next!;
  await client.erase({ zoneId: first.zoneId, id: first.id });
  expect((await client.bin({ after: first })).items.map(({ record }) => record.id)).toEqual([
    notes[2]!.id,
  ]);
});

it('keeps deleted things in the bin, a trip as one, and brings a trip back whole', async () => {
  const { client, personal, trip, header, flight, note } = await filled();
  const bin = async (query: Parameters<typeof client.bin>[0] = {}) =>
    (await client.bin(query)).items.map(({ record }) => record.id);
  const [gone] = await bin();
  expect(await bin()).toHaveLength(1);
  const entries = async () =>
    (await client.inventoryRecords({ view: 'entries', within: [{ zoneId: trip.id }] })).items.map(
      ({ record }) => record,
    );

  // A plan deleted inside a trip belongs to its app, not to this bin.
  expect(await client.setDeleted(trip.id, [flight], true)).toEqual([]);
  expect(await bin()).toEqual([gone]);
  await client.setDeleted(
    trip.id,
    (await client.zoneRecords(trip.id, { deleted: '1' })).items,
    false,
  );
  const inside = (await entries()).filter(({ type }) => type !== 'tupa.relation');
  const order = inside.toSorted((a, b) => Number(a.id === header.id) - Number(b.id === header.id));
  expect(await client.setDeleted(trip.id, order, true)).toEqual([]);

  expect(await bin()).toEqual([header.id, gone]);
  expect(await bin({ limit: 1 })).toEqual([header.id]);
  const { next } = await client.bin({ limit: 1 });
  expect(await bin({ limit: 1, after: next! })).toEqual([gone]);
  expect(await entries()).toEqual([]);
  const { zones } = await client.inventory();
  expect(zones.find(({ id }) => id === trip.id)).toMatchObject({ header: null, types: [] });

  const { items } = await client.bin({ zoneId: trip.id });
  expect(items.map(({ record }) => record.id)).toEqual([header.id, flight.id]);
  await client.setDeleted(
    trip.id,
    items.map(({ record }) => record),
    false,
  );
  expect(await entries()).toHaveLength(3);
  expect(await bin()).toEqual([gone]);

  // Something that changed since it was read stays.
  await client.setDeleted(personal, [note], true);
  expect((await client.setDeleted(personal, [note], false)).map(({ id }) => id)).toEqual([note.id]);
});

it('erases a thing with its versions and its file, and never something that is still kept', async () => {
  const { client, platform, personal, pdf, note } = await filled();
  const thing = { zoneId: personal, id: pdf.id };
  await expect(client.erase(thing)).rejects.toMatchObject({ status: 404 });
  const assetId = pdf.payload.assetId as string;
  // A second record of the same file keeps the file.
  const twin = await client.create('tupa.file', { ...pdf.payload, title: 'Twin.pdf' });
  await client.setDeleted(personal, [pdf], true);
  const size = async () => (await client.inventory()).zones[0];
  expect(await size()).toMatchObject({ files: 1, bytes: file.length });
  const cursor = (await client.pull()).cursor;
  await client.erase(thing);
  await expect(client.erase(thing)).rejects.toMatchObject({ status: 404 });
  expect(new Uint8Array(await client.zoneFile(personal, assetId))).toEqual(file);
  await client.setDeleted(personal, [twin], true);
  // In the bin it no longer counts, though it can still come back.
  expect(await size()).toMatchObject({ files: 0, bytes: 0 });
  await expect(client.zoneFile(personal, assetId)).resolves.toBeDefined();
  await client.erase({ zoneId: personal, id: twin.id });
  await expect(client.zoneFile(personal, assetId)).rejects.toMatchObject({ status: 404 });
  expect((await client.inventory()).zones[0]).toMatchObject({ files: 0, bytes: 0 });

  // Nothing of it is left in any table, and other devices learn that it is gone.
  for (const table of ['records', 'changes'])
    expect(JSON.stringify(await platform.db.all(`SELECT * FROM ${table}`))).not.toMatch(
      /Booking|Twin/,
    );
  const { items } = await client.pull(cursor);
  expect(items.map(({ record }) => record)).toMatchObject([
    { id: pdf.id, deleted: true, payload: {} },
    { id: twin.id, deleted: true, payload: {} },
  ]);
  // A device that was offline sends its edit. It is dropped without an error that blocks the rest.
  await client.setDeleted(
    personal,
    items.map(({ record }) => record),
    false,
  );
  expect((await client.bin()).items.map(({ record }) => record.payload.title)).toEqual(['Gone']);
  expect((await client.inventoryRecords({ q: 'umbrella' })).items[0]?.record.id).toBe(note.id);
});

it('erases a large trip in steps and ends every way into it', async () => {
  const { client, transport, trip, header } = await filled();
  const mia = new TupaClient('https://example.test', undefined, transport);
  await mia.register('mia@example.test', 'only a disposable fixture');
  const invited = { label: 'Lisbon', app: 'trip', recordId: header.id };
  await mia.join((await client.invite(trip.id, invited)).link.split('#')[1]!);
  client.credentials.zoneId = trip.id;
  for (let i = 0; i < 23; i++)
    await client.create('tupa.note', { title: `Idea ${i}`, content: '' });
  const thing = { zoneId: trip.id, id: header.id };
  await expect(mia.erase(thing)).rejects.toMatchObject({ status: 404 });
  await client.setDeleted(trip.id, [header], true);
  await expect(mia.erase(thing)).rejects.toMatchObject({ status: 404 });
  await client.erase(thing);
  expect((await client.bin()).items.map(({ record }) => record.id)).not.toContain(header.id);
  const { items } = await client.zoneRecords(trip.id);
  expect(items).toEqual([]);
  await expect(mia.zoneRecords(trip.id)).rejects.toMatchObject({ status: 404 });
});

it('keeps a restored trip, its contents and sharing when the last erase page races a restore', async () => {
  const { client, trip, platform, header, flight } = await filled();
  await client.invite(trip.id, { label: 'Trip', app: 'trip', recordId: header.id });
  await client.setDeleted(trip.id, [header], true);
  const [deleted] = (await client.bin({ zoneId: trip.id })).items;
  const batch = platform.db.batch.bind(platform.db);
  let raced = false;
  platform.db.batch = async (statements) => {
    if (!raced && statements.some(([sql]) => sql.includes("search='',source=NULL"))) {
      raced = true;
      await client.setDeleted(trip.id, [deleted!.record], false);
    }
    return batch(statements);
  };
  await expect(client.erase({ zoneId: trip.id, id: header.id })).rejects.toMatchObject({
    status: 409,
  });
  expect(raced).toBe(true);
  expect((await client.invites(trip.id)).items).toHaveLength(1);
  const page = await client.zoneRecords(trip.id);
  expect(page.items).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: header.id }), flight]),
  );
});

it('erases a live empty app record and its older versions with its zone', async () => {
  const { client, trip, header } = await filled();
  client.credentials.zoneId = trip.id;
  const empty = await client.create('app.test.list', {});
  await client.setDeleted(trip.id, [header], true);
  await client.erase({ zoneId: trip.id, id: header.id });
  expect(await client.get(empty.id)).toMatchObject({ deleted: true, payload: {} });
  expect((await client.pull()).items.filter(({ record }) => record.id === empty.id)).toHaveLength(
    1,
  );
});

it('puts a trip on its first day, also after the day has changed', async () => {
  const { client } = await fixture();
  const trip = await client.create('tupa.trip', { title: 'Iceland' });
  const occurred = async () => {
    const { items } = await client.inventoryRecords({ view: 'entries' });
    return items.find(({ record }) => record.id === trip.id)?.occurred;
  };
  expect(await occurred()).toBe(trip.createdAt);
  await client.update(trip.id, { tripV1: { startDay: '2027-05-24', endDay: '2027-05-30' } });
  expect(await occurred()).toBe('2027-05-24T00:00:00.000Z');
});

it('puts an expense on its own day', async () => {
  const { client } = await fixture();
  const lin = await client.create('tupa.participant', { name: 'Lin' });
  const spent = await client.create('tupa.purchase', {
    purchase: {
      day: '2026-03-02',
      title: 'Coffee',
      currency: 'EUR',
      totalMinor: 450,
      payer: lin.id,
      shares: [{ participant: lin.id, minor: 450 }],
    },
  });
  const { items } = await client.inventoryRecords({ view: 'entries' });
  expect(items.find(({ record }) => record.id === spent.id)?.occurred).toBe(
    '2026-03-02T00:00:00.000Z',
  );
});
