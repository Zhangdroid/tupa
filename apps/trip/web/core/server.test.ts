/// <reference types="node" />
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vite-plus/test';
import { TupaClient } from '@tupa/sdk';
import { sqliteDriver } from '@tupa/sdk/offline';
import { replicaStore } from '@tupa/app-web/records/replica';
import { fixture } from '../../../../server/runtime/test-installation';
import { removeTrip, settle, takeBack, updateTrip } from './actions';
import { readTrip, readTrips } from './model';
import { transfers } from './money';
import { addSamples } from './samples';

/** The server refuses some edits to money. A refused edit would keep the whole trip from syncing. */
async function device() {
  const { platform, client, transport } = await fixture();
  const store = replicaStore({
    db: sqliteDriver(new DatabaseSync(':memory:')),
    client: new TupaClient(platform.origin, client.credentials, transport),
    account: { origin: platform.origin, accountId: (await client.account()).id },
    directory: 'tupa.trip',
    interval: 0,
  });
  await addSamples(store, 'en');
  await store.sync();
  expect(store.getSnapshot()).toMatchObject({ sync: 'synced', pending: 0 });
  const trips = () => readTrips(store.getSnapshot().records);
  const [kyoto] = trips();
  return {
    store,
    trips,
    zoneId: kyoto!.zoneId,
    read: () => readTrip(store.getSnapshot().records, kyoto!.record.id)!,
  };
}

it('deletes a trip with expenses and brings it back', async () => {
  const { store, trips, read } = await device();
  const before = read();
  const undo = await removeTrip(store, before);
  await store.sync();
  expect(store.getSnapshot()).toMatchObject({ sync: 'synced', pending: 0 });
  expect(trips()).toHaveLength(4);
  await undo();
  await store.sync();
  expect(store.getSnapshot()).toMatchObject({ sync: 'synced', pending: 0 });
  expect(read().purchases).toHaveLength(before.purchases.length);
  expect(read().people.map((person) => person.payload.name)).toEqual(['Me', 'Mia', 'Theo']);
  await store.close();
}, 30_000);

it('deletes a trip after a payment was recorded', async () => {
  const { store, trips, zoneId, read } = await device();
  const [transfer] = transfers(
    read().purchases.map(({ id, payload }) => ({ id, purchase: payload.purchase })),
    [],
  );
  await settle(store, zoneId, transfer!, '2027-04-06');
  expect(read().purchases.some((purchase) => purchase.locked)).toBe(true);
  await store.sync();
  await removeTrip(store, read());
  await store.sync();
  expect(store.getSnapshot()).toMatchObject({ sync: 'synced', pending: 0 });
  expect(trips()).toHaveLength(4);
  await store.close();
}, 30_000);

it('keeps an own picture, a face and a common currency on the server', async () => {
  const { store, zoneId, read } = await device();
  const { title, details, record } = read();
  const cover = { width: 1200, height: 800, color: '#26404c' };
  const input = { title, scene: 'arch', photo: undefined };
  await updateTrip(store, read(), {
    ...input,
    details: { ...details, settleCurrency: 'EUR', rates: { JPY: 0.0061 } },
    own: { file: new Blob(['sea']), cover },
  });
  await store.write(zoneId, [
    { kind: 'update', id: read().people[1]!.id, patch: { emoji: '🐧' }, file: new Blob(['me']) },
  ]);
  await store.sync();
  expect(store.getSnapshot()).toMatchObject({ sync: 'synced', pending: 0 });
  expect(record.payload.photo).toBeDefined();
  expect(read().record.payload).toMatchObject({ cover, tripV1: { settleCurrency: 'EUR' } });
  expect(read().record.payload.photo).toBeUndefined();
  const { assetId } = read().record.payload;
  expect(await (await store.file(zoneId, assetId!))?.text()).toBe('sea');

  // Saving the form again keeps it, and a drawing takes its place.
  await updateTrip(store, read(), { ...input, details, keepOwn: true });
  expect(read().record.payload.assetId).toBe(assetId);
  await updateTrip(store, read(), { ...input, details, photo: null });
  expect(read().record.payload.assetId).toBeUndefined();
  expect(read().record.payload).toMatchObject({ drawn: true });
  await store.sync();
  expect(store.getSnapshot()).toMatchObject({ sync: 'synced', pending: 0 });
  await store.close();
}, 30_000);

it('takes a wrong payment back on the server, and the debt returns', async () => {
  const { store, zoneId, read } = await device();
  const debts = () =>
    transfers(
      read().purchases.map(({ id, payload }) => ({ id, purchase: payload.purchase })),
      read()
        .repayments.filter(({ reversed }) => !reversed)
        .map(({ payload }) => payload.repayment),
    );
  const before = debts();
  const done = await settle(store, zoneId, before[0]!, '2027-04-06');
  await store.sync();
  expect(debts()).toHaveLength(before.length - 1);
  // Taken back on a phone whose clock is a day behind.
  await takeBack(store, zoneId, done, '2027-04-05');
  await store.sync();
  expect(store.getSnapshot()).toMatchObject({ sync: 'synced', pending: 0 });
  expect(debts()).toEqual(before);
  await store.close();
}, 30_000);
