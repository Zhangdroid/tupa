import { DatabaseSync } from 'node:sqlite';
import { test, expect } from 'vite-plus/test';
import { appProjectionPage } from '@tupa/schemas/projections';
import { appProjectionPurpose } from '@tupa/schemas/app-projections';
import { fixture } from '../../../../server/runtime/test-installation';
import { ProjectionCache } from './projections';
import { summarizeDataFlows } from './privacy-review';
import { OfflineReplica, sqliteDriver } from './offline';
import { TupaClient } from './index';

test('custom views reject private fields, withdraw locally and keep stale edits for review', async () => {
  const {
    client: owner,
    transport,
    platform: { origin },
  } = await fixture();
  const type = 'example.study.session';
  const spec = {
    fields: { minutes: { type: 'integer' as const }, title: { type: 'text' as const } },
    projects: ['title', 'minutes'],
  };
  const purpose = appProjectionPurpose(type, spec);
  expect(purpose).toBe('app.selected.v1:example.study.session:minutes=integer,title=text');
  await owner.installApp({ version: 2, appId: 'example.study', types: { [type]: spec } });
  const { id: accountId, zoneId } = await owner.account();
  const participantId = (await owner.create('tupa.participant', { name: 'Member' })).id;
  const { id: bindingId } = await owner.bindParticipant(zoneId, participantId);
  const personalSelectionV1 = { participantId, selected: true, purpose };
  const session = await owner.create(type, {
    title: 'Read',
    minutes: 30,
    secret: 'hidden',
    personalSelectionV1,
  });
  await owner.setProjectionPolicy(zoneId, purpose, true);
  const grant = await owner.createProjectionGrant({
    bindingId,
    purpose,
    appId: 'example.schedule',
  });
  const reader = new TupaClient(origin, { accessToken: grant.token }, transport);
  const db = new DatabaseSync(':memory:');
  try {
    const driver = sqliteDriver(db);
    const replica = new OfflineReplica(driver, { origin, accountId, zoneId }, owner);
    await replica.sync();
    const cache = new ProjectionCache(
      driver,
      grant,
      (c) => reader.projectionPage(c),
      appProjectionPage,
      (q) => reader.projectionDelta(q),
    );
    await cache.refresh();
    expect(cache.verified(grant)?.items[0]?.values).toEqual({ title: 'Read', minutes: 30 });
    const page = appProjectionPage.parse(await reader.projectionPage());
    const first = page.items[0]!;
    for (const values of [
      { ...first.values, secret: 'hidden' },
      { ...first.values, minutes: '30' },
      { title: 'Read' },
    ])
      expect(appProjectionPage.safeParse({ ...page, items: [{ ...first, values }] }).success).toBe(
        false,
      );
    expect(JSON.stringify(await summarizeDataFlows(owner))).not.toContain(type);
    expect(
      (await owner.accessAudit()).items.some((item) => item.purpose === 'app.selected.v1'),
    ).toBe(true);
    replica.update(session.id, { minutes: 40, personalSelectionV1 });
    expect(replica.pending()[0]?.expected).toBe(session.updatedAt);
    await owner.revise(session, {
      patch: { personalSelectionV1: { ...personalSelectionV1, selected: false } },
    });
    await expect(replica.sync()).rejects.toMatchObject({ status: 409 });
    expect(replica.pending()).toHaveLength(1);
    await cache.refresh();
    expect(cache.verified(grant)?.items).toEqual([]);
    await owner.uninstallApp('example.study');
    await expect(cache.refresh()).rejects.toMatchObject({ status: 401 });
    expect(cache.read()).toBeUndefined();
  } finally {
    db.close();
  }
});
