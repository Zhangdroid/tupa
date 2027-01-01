/// <reference types="node" />
import { DatabaseSync } from 'node:sqlite';
import { it, expect, afterEach } from 'vite-plus/test';
import { fixture } from '../../../../server/runtime/test-installation';
import { AppRegistry, type AppReview } from './app-registry';
import { OfflineReplica, sqliteDriver } from './offline';
import { TupaClient } from './index';

const id = 'example.calendar';
const policy = { kind: 'event.time' as const, recordTypes: ['tupa.booking' as const] };
function release(version: string, allowMcp = false, appId = id) {
  return {
    manifest: {
      version: 1,
      appId,
      recordTypes: ['tupa.event'],
      requests: [{ kind: 'evidence', policy, allowMcp }],
    },
    metadata: { version: 1, appId, release: version, api: { min: 1, max: 1 } },
  };
}
function decision({ fingerprint }: AppReview) {
  return { fingerprint, confirm: true as const };
}
const cleanup: DatabaseSync[] = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()!.close();
});
async function setup() {
  const context = await fixture();
  const db = new DatabaseSync(':memory:');
  cleanup.push(db);
  const driver = sqliteDriver(db);
  const registry = await AppRegistry.open(driver, context.client);
  return { db, driver, registry, ...context };
}

it('installs, upgrades and removes only local metadata while preserving explicitly issued grants and unsent records', async () => {
  const { registry, client, db, driver, platform } = await setup();
  const { id: accountId, zoneId } = await client.account();
  const replica = new OfflineReplica(
    driver,
    { origin: platform.origin, zoneId, accountId },
    client,
  );
  replica.create('tupa.task', { title: 'private draft' });
  const pending = replica.pending();
  const install = await registry.preview(id, release('1.0.0'));
  expect(install.plan.action).toBe('install');
  expect(install.plan.review.consent).toBe(true);
  expect(registry.installed()).toEqual([]);
  const receipt = await registry.confirm(install, decision(install));
  expect(await registry.confirm(install, decision(install))).toEqual(receipt);
  expect(receipt.revision).toBe(1);
  expect((await client.authorizations()).apps).toEqual([]);
  const grant = await client.createAppGrant({ appId: id, zoneId, policy, allowMcp: true });
  const before = await client.authorizations();
  const stale = await registry.preview(id, release('1.0.0'));
  expect(stale.grants).toMatchObject([
    { coverage: 'outside_declaration', grant: { id: grant.id } },
  ]);
  const upgrade = await registry.preview(id, release('1.1.0', true));
  expect(upgrade.plan.access.added).toMatchObject([{ via: 'mcp', recordType: 'tupa.booking' }]);
  expect(upgrade.grants).toMatchObject([{ coverage: 'declared' }]);
  await registry.confirm(upgrade, decision(upgrade));
  const reopened = await AppRegistry.open(driver, client);
  expect(reopened.installed()).toMatchObject([
    { appId: id, revision: 2, current: release('1.1.0', true) },
  ]);
  const remove = await reopened.preview(id, null);
  expect(remove.grants).toMatchObject([{ coverage: 'retained_after_removal' }]);
  await reopened.confirm(remove, decision(remove));
  expect(registry.installed()).toEqual([]);
  expect(registry.history(id).map((row) => row.revision)).toEqual([3, 2, 1]);
  expect(registry.history(id, 2)).toEqual([receipt]);
  expect(replica.pending()).toEqual(pending);
  expect(await client.authorizations()).toEqual(before);
  const reused = await registry.preview(id, release('1.0.0', true));
  expect(reused.plan.blocked).toContain('release_reused');
  await expect(registry.confirm(reused, decision(reused))).rejects.toThrow(
    'app_change_unavailable',
  );
  const stored = JSON.stringify(db.prepare('SELECT * FROM tupa_app_registry_v1').all());
  for (const secret of [
    grant.id,
    grant.token,
    client.credentials.accessToken,
    'private draft',
    zoneId,
  ])
    expect(stored).not.toContain(secret);
});

it('rejects changed grants, forged plans, untrusted built-ins and stale concurrent decisions', async () => {
  const { registry, client, driver } = await setup();
  const preview = await registry.preview(id, release('2.0.0'));
  const altered = structuredClone(preview);
  altered.plan.access.added = [];
  await expect(registry.confirm(altered, decision(preview))).rejects.toThrow(
    'app_confirmation_required',
  );
  await expect(registry.preview('tupa.trip', release('1.0.0', true, 'tupa.trip'))).rejects.toThrow(
    'untrusted_app_manifest',
  );
  await expect(registry.preview('example.other', release('1.0.0'))).rejects.toThrow(
    'app_id_mismatch',
  );
  const incompatible = release('1.2.3');
  incompatible.metadata.api = { min: 2, max: 2 };
  const blocked = await registry.preview(id, incompatible);
  await expect(registry.confirm(blocked, decision(blocked))).rejects.toThrow(
    'app_change_unavailable',
  );
  await client.createAppGrant({ appId: id, zoneId: client.credentials.zoneId!, policy });
  await expect(registry.confirm(preview, decision(preview))).rejects.toThrow('app_review_changed');
  expect(registry.history(id)).toEqual([]);
  const other = await AppRegistry.open(driver, client);
  const first = await registry.preview(id, release('2.0.0'));
  const another = await other.preview(id, release('3.0.0'));
  const result = await Promise.allSettled([
    registry.confirm(first, decision(first)),
    other.confirm(another, decision(another)),
  ]);
  expect(result.filter((row) => row.status === 'fulfilled')).toHaveLength(1);
  expect(registry.history(id)).toHaveLength(1);
});

it('separates hosts and account sessions and never keys grants by token label', async () => {
  const { registry, client, driver, transport, platform, post } = await setup();
  const pat = await post('me/tokens', { label: id });
  const review = await registry.preview(id, release('1.0.0'));
  expect(review.grants).toEqual([]);
  await registry.confirm(review, decision(review));
  const different = new TupaClient(platform.origin, undefined, transport);
  await different.register('isolated@example.test', 'isolated owner password');
  expect((await AppRegistry.open(driver, different)).installed()).toEqual([]);
  const host = new TupaClient('https://elsewhere.test', client.credentials, transport);
  expect((await AppRegistry.open(driver, host)).installed()).toEqual([]);
  await expect(
    AppRegistry.open(
      driver,
      new TupaClient(platform.origin, { accessToken: pat.token }, transport),
    ),
  ).rejects.toMatchObject({ status: 403 });
  client.credentials = different.credentials;
  expect(() => registry.installed()).toThrow('session_changed');
  await expect(registry.preview(id, null)).rejects.toThrow('session_changed');
});
