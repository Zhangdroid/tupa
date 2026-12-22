/// <reference types="node" />
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vite-plus/test';
import { TupaClient } from '@tupa/sdk';
import { sqliteDriver } from '@tupa/sdk/offline';
import { replicaStore } from '@tupa/app-web/records/replica';
import { fixture } from '../../../../server/runtime/test-installation';
import { removeTrip, settle } from './actions';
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
  expect(trips()).toHaveLength(3);
  await undo();
  await store.sync();
  expect(store.getSnapshot()).toMatchObject({ sync: 'synced', pending: 0 });
  expect(read().purchases).toHaveLength(before.purchases.length);
  expect(read().people.map((person) => person.payload.name)).toEqual(['Me', 'Mia', 'Theo']);
  await store.close();
});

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
  expect(trips()).toHaveLength(3);
  await store.close();
});
