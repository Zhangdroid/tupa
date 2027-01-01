import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { TupaClient } from '@tupa/sdk';
import { sqliteDriver } from '@tupa/sdk/offline';
import { replicaStore } from '../../packages/web/app/src/records/replica';
import { addThings } from '../../services/demo/src/things';
import { addSamples, removeSamples } from '../../apps/trip/web/core/samples';

interface Person {
  name: string;
  email: string;
  password: string;
}

/**
 * Makes the accounts that are missing and gives the reviewer fresh example trips. The reviewer does
 * not run the server: whoever tries to delete an account deletes only that one.
 */
export async function prepare(
  origin: string,
  bootstrap: string | undefined,
  { owner, reviewer }: { owner?: Person; reviewer: Person },
  now: Date,
  /** The folder with the files of the examples. With it the account also gets photos, files and notes. */
  files?: string,
) {
  const open = () => new TupaClient(origin, undefined, (url, init) => fetch(url, init));
  const ask = async <T>(path: string, body: unknown, token?: string) => {
    const response = await fetch(origin + '/v1/auth/' + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw Error(`${path} answered HTTP ${response.status}.`);
    return (await response.json()) as T;
  };

  const { open: waits, sandbox } = await open().setupState();
  if (sandbox) throw Error('Anyone who signs in to a sandbox can erase it. Use another server.');
  const missing =
    'An account is missing. Run node scripts/deploy/review.mjs trips where the server was made.';
  if (waits) {
    if (!owner || !bootstrap) throw Error(missing);
    const { ticket } = await ask<{ ticket: string }>('setup', { bootstrap });
    await open().register(owner.email, owner.password, {
      name: owner.name,
      bootstrap: 'setup_' + ticket,
    });
  }

  const client = open();
  const known = await client.login(reviewer.email, reviewer.password).then(
    () => true,
    (error: { status?: number }) => {
      if (error.status === 401) return false;
      throw error;
    },
  );
  if (!known) {
    if (!owner) throw Error(missing);
    const admin = open();
    await admin.login(owner.email, owner.password);
    const { token } = await ask<{ token: string }>(
      'invites',
      { email: reviewer.email },
      admin.credentials.accessToken,
    );
    await client.register(reviewer.email, reviewer.password, {
      name: reviewer.name,
      invite: token,
    });
    await admin.logout();
  }

  const store = replicaStore({
    db: sqliteDriver(new DatabaseSync(':memory:')),
    client,
    account: { origin, accountId: (await client.account()).id },
    directory: 'tupa.trip',
    interval: 0,
  });
  await store.sync();
  await removeSamples(store);
  await addSamples(store, 'en', now);
  await store.sync();
  const { sync, pending, records } = store.getSnapshot();
  await store.close();
  if (files) {
    if (!(await client.ownedRecords('tupa.photo', { limit: 1 })).items.length)
      await addThings(
        client,
        (english) => english,
        async (name) => new Uint8Array(await readFile(`${files}/${name}`)).buffer,
      );
    // Someone else can open one trip, so there is something to see and to end.
    const [trip] = (await client.ownedRecords('tupa.trip', { limit: 1 })).items;
    if (trip) await client.share(trip.zoneId, 'Grandma', 'view');
  }
  await client.logout();
  if (sync !== 'synced' || pending) throw Error(`The trips did not all arrive: ${sync}.`);
  return records.filter(({ type }) => type === 'tupa.trip').map(({ payload }) => payload.title);
}
