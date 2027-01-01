import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vite-plus/test';
import { appProjectionPage } from '@tupa/schemas/projections';
import { appProjectionPurpose } from '@tupa/schemas/app-projections';
import { fixture } from '../../../../server/runtime/test-installation';
import { TupaClient } from './index';
import { ProjectionCache } from './projections';
import { OfflineReplica, sqliteDriver } from './offline';
import {
  ProjectionAutomation,
  type ProjectionAutomationAccess,
  type ProjectionTaskPreview,
} from './automation';
import { uuid7 } from './uuid';

async function setup(db: DatabaseSync) {
  const {
    client: owner,
    transport,
    platform: { origin },
  } = await fixture();
  const { id: accountId, zoneId } = await owner.account();
  const scope = { origin, accountId, zoneId };
  const sharedId = (await owner.createZone('Garden')).id;
  const garden = new TupaClient(origin, { ...owner.credentials, zoneId: sharedId }, transport);
  const type = 'example.garden.harvest';
  const spec = {
    fields: { crop: { type: 'text' as const }, ripe: { type: 'boolean' as const } },
    projects: ['crop', 'ripe'],
  };
  const purpose = appProjectionPurpose(type, spec);
  await owner.installApp({ version: 2, appId: 'example.garden', types: { [type]: spec } });
  const participantId = (await garden.create('tupa.participant', { name: 'Gardener' })).id;
  const personalSelectionV1 = { participantId, selected: true, purpose };
  const row = await garden.create(type, {
    crop: 'Secret crop',
    ripe: true,
    privateNote: 'Hidden',
    personalSelectionV1,
  });
  const { id: bindingId } = await owner.bindParticipant(sharedId, participantId);
  await owner.setProjectionPolicy(sharedId, purpose, true);
  const appId = 'example.cook';
  const grant = await owner.createProjectionGrant({ appId, bindingId, purpose });
  const reader = new TupaClient(origin, { accessToken: grant.token }, transport);
  const driver = sqliteDriver(db);
  const replica = new OfflineReplica(driver, scope, owner);
  let connected = true;
  const cache = new ProjectionCache(
    driver,
    grant,
    async (cursor) => {
      if (!connected) throw Error('offline');
      return reader.projectionPage(cursor);
    },
    appProjectionPage,
  );
  await cache.refresh();
  const key = cache.verified(grant)!.items[0]!.key;
  const access: ProjectionAutomationAccess = {
    ...scope,
    appId,
    key,
    purpose,
    grantId: grant.id,
    expiresAt: grant.expiresAt,
    revision: 'approved',
    scope: grant.scope,
    rule: { id: uuid7(), field: 'ripe', equals: true, target: 'tupa.task', title: 'Plan dinner' },
  };
  let current: ProjectionAutomationAccess | undefined = access;
  const open = () => new ProjectionAutomation(owner, replica, cache, scope, () => current);
  const workflow = open();
  const preview = async () => {
    const result = await workflow.preview(access.rule.id, key);
    if (result.state !== 'review') throw Error('expected_review');
    return result.preview;
  };
  const approve = (value: ProjectionTaskPreview) =>
    workflow.approve(value, { action: 'create', confirm: true, fingerprint: value.fingerprint });
  return {
    owner,
    garden,
    replica,
    open,
    workflow,
    access,
    cache,
    row,
    personalSelectionV1,
    preview,
    approve,
    set: (value?: ProjectionAutomationAccess) => {
      current = value;
    },
    offline: () => {
      connected = false;
    },
  };
}

test('one approved task per selected entry across retries, restart, sync and deletion', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    const { preview, approve, replica, owner, open, access, workflow } = await setup(db);
    expect(JSON.stringify(workflow)).toBe('{}');
    const view = await preview();
    expect(JSON.stringify(view)).not.toContain('Secret crop');
    await expect(approve({ ...view, title: 'Changed' })).rejects.toThrow('review_changed');
    const [a, b] = await Promise.all([approve(view), approve(view)]);
    expect(a.id).toBe(b.id);
    expect(a.created).not.toBe(b.created);
    expect(replica.pending()).toHaveLength(1);
    expect(replica.get(a.id)?.payload).toEqual({ title: 'Plan dinner' });
    const inspect = () => open().preview(access.rule.id, access.key);
    expect(await inspect()).toEqual({ state: 'existing', id: a.id });
    await replica.sync();
    const task = await owner.get(a.id);
    expect(task.source).toMatch(/^projection-task:v1:[a-f0-9]{64}$/);
    expect(task.zoneId).toBe(access.zoneId);
    expect(JSON.stringify(task)).not.toContain(access.key);
    replica.delete(a.id);
    expect(await inspect()).toEqual({ state: 'existing', id: a.id });
  } finally {
    db.close();
  }
});

test('changed rules, local denial, edited and withdrawn entries and revoked readers cannot write', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    const {
      preview,
      approve,
      replica,
      owner,
      garden,
      access,
      row,
      set,
      personalSelectionV1,
      cache,
      workflow,
    } = await setup(db);
    const draft = await preview();
    set({ ...access, revision: 'replacement' });
    await expect(approve(draft)).rejects.toThrow('review_changed');
    set();
    await expect(preview()).rejects.toThrow('automation_access_denied');
    set({ ...access, expiresAt: Date.now() });
    await expect(preview()).rejects.toThrow('automation_access_denied');
    set({ ...access, rule: { ...access.rule, equals: 'true' } });
    expect(await workflow.preview(access.rule.id, access.key)).toEqual({ state: 'ineligible' });
    set({ ...access, appId: 'example.other' });
    await expect(preview()).rejects.toThrow('automation_access_denied');
    set(access);
    const before = await preview();
    const changed = await garden.revise(row, { patch: { crop: 'Other crop' } });
    await expect(approve(before)).rejects.toThrow('review_changed');
    const latest = await preview();
    const withdrawn = await garden.revise(changed, {
      patch: { personalSelectionV1: { ...personalSelectionV1, selected: false } },
    });
    await expect(approve(latest)).rejects.toThrow('review_changed');
    expect(await workflow.preview(access.rule.id, access.key)).toEqual({ state: 'ineligible' });
    await garden.revise(withdrawn, { patch: { personalSelectionV1 } });
    const restored = await preview();
    await owner.revokeProjectionGrant(access.grantId);
    await expect(approve(restored)).rejects.toMatchObject({ status: 401 });
    expect(cache.read()).toBeUndefined();
    expect(replica.pending()).toEqual([]);
  } finally {
    db.close();
  }
});

test('pending reviews cannot run after cancellation, logout or a failed refresh', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    const { preview, approve, replica, workflow, offline, cache } = await setup(db);
    const cancelled = await preview();
    workflow.cancel(cancelled);
    await expect(approve(cancelled)).rejects.toThrow('review_changed');
    const pending = approve(await preview());
    workflow.clear();
    await expect(pending).rejects.toThrow('review_changed');
    const draft = await preview();
    offline();
    await expect(approve(draft)).rejects.toThrow('offline');
    expect(cache.read()?.stale).toBe(true);
    expect(replica.pending()).toEqual([]);
  } finally {
    db.close();
  }
});
