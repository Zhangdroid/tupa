/// <reference types="node" />
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { fixture } from '../../../../server/runtime/test-installation';
import { BackgroundSync } from './background-sync';
import { OfflineReplica, sqliteDriver } from './offline';
import { revokeReplica } from './revocation';
import { TupaClient } from './index';

const databases: DatabaseSync[] = [];
afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});
function storage() {
  const db = new DatabaseSync(':memory:');
  databases.push(db);
  return { db, driver: sqliteDriver(db) };
}

async function setup() {
  const { client, platform, transport } = await fixture();
  const { id: accountId, zoneId } = await client.account();
  const scope = { origin: platform.origin, accountId, zoneId };
  const { db, driver } = storage();
  const jobs = new BackgroundSync(driver, scope);
  return { client, scope, db, driver, jobs, transport };
}

it('keeps a local profile identity, isolates selected zones and never includes private fields', async () => {
  const { client, scope, driver, jobs } = await setup();
  const other = { ...scope, zoneId: (await client.createZone('private zone')).id };
  const a = new OfflineReplica(driver, scope, client);
  const b = new OfflineReplica(driver, other, client);
  const note = a.create('tupa.note', { title: 'private title', content: 'private body' });
  const op = a.pending()[0]!.op;
  jobs.register(scope);
  await jobs.run(
    () => {
      throw Error('private error');
    },
    { backoff: { initialMs: 10, maxMs: 100 } },
  );
  const selected = [
    { zoneId: scope.zoneId, replica: a },
    { zoneId: other.zoneId, replica: b },
  ];
  const status = jobs.deviceStatus(selected);
  expect(status.zones).toMatchObject([
    { pending: 1, pendingRecords: 1, registered: true, retry: { failures: 1 } },
    { pending: 0, pendingRecords: 0, registered: false, retry: null },
  ]);
  for (const privateValue of ['private', op, note.id, client.credentials.accessToken])
    expect(JSON.stringify(status)).not.toContain(privateValue);
  const same = new BackgroundSync(driver, scope);
  expect(same.deviceStatus([])).toEqual({ deviceId: status.deviceId, zones: [] });
  const guest = new BackgroundSync(driver, { ...scope, grantId: 'guest' });
  expect(guest.deviceStatus([]).deviceId).not.toBe(status.deviceId);
  expect(() => guest.deviceStatus(selected)).toThrow('scope_mismatch');
  expect(() => jobs.deviceStatus([...selected, ...selected])).toThrow('duplicate_zone');
  expect(() => new BackgroundSync(storage().driver, scope).deviceStatus(selected)).toThrow(
    'storage_mismatch',
  );
  await revokeReplica(driver, scope, async () => {});
  expect(() => jobs.deviceStatus(selected)).toThrow('replica_locked');
  expect(jobs.deviceStatus(selected.slice(1)).zones).toHaveLength(1);
});

it('counts identically labelled logins individually, tracks only observed IDs and revokes one reviewed session', async () => {
  const { scope, driver, jobs, transport, client, db } = await setup();
  const issue = async () => {
    const response = await transport(new URL('/v1/auth/login', scope.origin), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'owner@example.test',
        password: 'only a disposable fixture',
        device: 'Laptop',
      }),
    });
    expect(response.status).toBe(200);
    return new TupaClient(scope.origin, await response.json(), transport);
  };
  const first = await issue(),
    second = await issue();
  const previous = await jobs.reviewLogins(first);
  const one = previous.items.find((row) => row.current)!;
  const same = previous.items.filter((row) => row.device === one.device);
  expect(same.length).toBeGreaterThanOrEqual(2);
  expect(same.filter((row) => row.observedHere)).toHaveLength(1);
  const next = new BackgroundSync(driver, scope);
  const inspection = await next.reviewLogins(second);
  const two = inspection.items.find((row) => row.current)!;
  expect(one.id).not.toBe(two.id);
  expect(new Set(inspection.items.filter((row) => row.observedHere).map((row) => row.id))).toEqual(
    new Set([one.id, two.id]),
  );
  expect(JSON.stringify(db.prepare('SELECT * FROM tupa_observed_sessions_v1').all())).not.toContain(
    first.credentials.accessToken,
  );
  await expect(
    next.revokeOtherLogin(second, inspection, two.id, { confirm: true }),
  ).rejects.toThrow('review_required');
  await expect(
    next.revokeOtherLogin(second, { ...inspection }, one.id, { confirm: true }),
  ).rejects.toThrow('review_required');
  await expect(
    next.revokeOtherLogin(client, inspection, one.id, { confirm: true }),
  ).rejects.toThrow('review_changed');
  const latest = await next.reviewLogins(second);
  await next.revokeOtherLogin(second, latest, one.id, { confirm: true });
  await expect(next.revokeOtherLogin(second, latest, one.id, { confirm: true })).rejects.toThrow(
    'review_required',
  );
  await expect(first.account()).rejects.toMatchObject({ status: 401 });
  expect((await second.account()).id).toBe(scope.accountId);
  expect((await client.account()).id).toBe(scope.accountId);
  expect((await next.reviewLogins(second)).items.some((row) => row.id === one.id)).toBe(false);
});

it('rejects mismatched or switched sessions before marking an installation', async () => {
  const { scope, driver, jobs, client, db } = await setup();
  const sessions = vi.spyOn(client, 'loginSessions');
  await expect(
    new BackgroundSync(driver, { ...scope, accountId: 'wrong' }).reviewLogins(client),
  ).rejects.toThrow('account_mismatch');
  await expect(
    new BackgroundSync(driver, { ...scope, grantId: 'invitation' }).reviewLogins(client),
  ).rejects.toThrow('scope_mismatch');
  expect(sessions).not.toHaveBeenCalled();
  sessions.mockImplementation(async () => {
    client.credentials = { ...client.credentials };
    return { version: 1, items: [] };
  });
  await expect(jobs.reviewLogins(client)).rejects.toThrow('session_changed');
  sessions.mockResolvedValue({ version: 1, items: [] });
  await expect(jobs.reviewLogins(client)).rejects.toThrow('invalid_inventory');
  expect(db.prepare('SELECT * FROM tupa_observed_sessions_v1').all()).toEqual([]);
});
