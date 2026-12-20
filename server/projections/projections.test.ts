import { expect, it } from 'vite-plus/test';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { TupaClient } from '@tupa/sdk';
import { OfflineReplica, sqliteDriver } from '@tupa/sdk/offline';
import { ProjectionCache } from '@tupa/sdk/projections';
import { financialPage, visitPage } from '@tupa/schemas/projections';
import { equalShares } from '@tupa/schemas/finance';
import { fixture } from '../runtime/test-installation';
import { guestListener } from '../sharing/guest-listener';
import type { Arg } from '../core/platform';
import { render } from './reader';

const purpose = 'finance.activity.v1';
async function trip() {
  const context = await fixture();
  const { client, platform, transport } = context;
  const zoneId = (await client.createZone('Shared')).id;
  client.credentials.zoneId = zoneId;
  const payer = (await client.create('tupa.participant', { name: 'Payer' })).id;
  const guest = (await client.create('tupa.participant', { name: 'Guest' })).id;
  const purchase = (totalMinor: number) => ({
    purchase: {
      day: '2026-12-20',
      currency: 'JPY',
      payer,
      totalMinor,
      shares: equalShares(totalMinor, [payer, guest]),
    },
  });
  const receipt = await client.create('tupa.purchase', purchase(12000));
  const binding = await client.bindParticipant(zoneId, payer);
  await client.setProjectionPolicy(zoneId, purpose, true);
  const grant = await client.createProjectionGrant({
    appId: 'example.money',
    bindingId: binding.id,
    purpose,
  });
  const reader = new TupaClient(platform.origin, { accessToken: grant.token }, transport);
  return { ...context, zoneId, payer, guest, purchase, receipt, binding, grant, reader };
}

it('confirms a guest through the separate guest listener without sending account credentials', async () => {
  const { platform, client, zoneId, guest, app, transport } = await trip();
  const other = new TupaClient(platform.origin, undefined, transport);
  await other.register('member@example.test', 'a disposable password');
  const invitation = await client.share(zoneId, 'Member');
  const listener = guestListener(app);
  const { remote, code, contact } = await TupaClient.accept(
    invitation.link,
    'Guest',
    async (url, init) => listener.request(url instanceof URL ? url.href : url, init),
  );
  await client.approve(contact, code!);
  const pending = await client.bindParticipant(zoneId, guest, contact);
  const claim = await remote.proveBinding(pending.id, pending.challenge!);
  expect(claim.participantId).toBe(guest);
  await other.acceptBinding(pending.id, claim);
  const grant = await other.createProjectionGrant({
    bindingId: pending.id,
    purpose,
    appId: 'example.money',
  });
  const reader = new TupaClient(platform.origin, { accessToken: grant.token }, transport);
  expect((await reader.projectionPage()).items[0]).toMatchObject({
    cashDeltaMinor: 0,
    spendingMinor: 6000,
  });
  await remote.leave();
  await expect(reader.projectionPage()).rejects.toMatchObject({ status: 401 });
});

it('does not release a result after cancellation during the source read', async () => {
  const { client, reader, grant, platform } = await trip();
  const all = platform.db.all.bind(platform.db);
  let revoked = false;
  platform.db.all = async <T>(sql: string, ...args: Arg[]) => {
    const result = await all<T>(sql, ...args);
    if (!revoked && sql.includes("json_extract(doc,'$.payload') AS data")) {
      revoked = true;
      await client.revokeProjectionGrant(grant.id);
    }
    return result;
  };
  await expect(reader.projectionPage()).rejects.toMatchObject({ status: 401 });
  expect(revoked).toBe(true);
});

it('retains an entire stale snapshot on a failed page and purges on loss of authority', async () => {
  const { reader, client, grant, purchase, receipt } = await trip();
  await client.create('tupa.purchase', purchase(2000));
  const db = new DatabaseSync(':memory:');
  try {
    let fail = false;
    const open = () =>
      new ProjectionCache(
        sqliteDriver(db),
        grant,
        async (cursor) => {
          if (fail && cursor) throw Error('offline');
          return reader.projectionPage({ ...cursor, limit: 1 });
        },
        financialPage,
      );
    const cache = open();
    await cache.refresh();
    const first = cache.read()!;
    expect(first.items).toHaveLength(2);
    expect(first.stale).toBe(false);
    const reopened = open();
    expect(reopened.read()?.stale).toBe(true);
    await client.revise(receipt, { patch: purchase(9000) });
    fail = true;
    await expect(reopened.refresh()).rejects.toThrow('offline');
    expect(reopened.read()?.items).toEqual(first.items);
    fail = false;
    await reopened.refresh();
    expect(
      reopened
        .read()!
        .items.find((i) => i.key === first.items.find((a) => a.spendingMinor === 6000)!.key)
        ?.spendingMinor,
    ).toBe(4500);
    await client.revokeProjectionGrant(grant.id);
    await expect(reopened.refresh()).rejects.toMatchObject({ status: 401 });
    expect(reopened.read()).toBeUndefined();
    expect(cache.read()).toBeUndefined();
  } finally {
    db.close();
  }
});

it('retains a conflicting offline split, with its original revision, after reopening', async () => {
  const { client, zoneId, platform, purchase, receipt } = await trip();
  const { id: accountId } = await client.account();
  const db = new DatabaseSync(':memory:');
  try {
    const open = () =>
      new OfflineReplica(sqliteDriver(db), { zoneId, origin: platform.origin, accountId }, client);
    const local = open();
    await local.sync();
    local.update(receipt.id, purchase(8000));
    const original = local.pending();
    expect(original[0]?.expected).toBe(receipt.updatedAt);
    await client.revise(receipt, { patch: purchase(10000) });
    const reopened = open();
    await expect(reopened.sync()).rejects.toMatchObject({
      status: 409,
      message: 'revision_conflict',
    });
    expect(reopened.pending()).toEqual(original);
    expect(reopened.get(receipt.id)?.payload).toEqual(purchase(8000));
    expect((await client.get(receipt.id)).payload).toEqual(purchase(10000));
    const confirmed = reopened.confirmed(receipt.id)!;
    expect(confirmed.payload).toEqual(purchase(10000));
    expect(() =>
      reopened.acceptConfirmed(
        receipt.id,
        receipt.updatedAt,
        original.map((op) => op.op),
      ),
    ).toThrow('review_changed');
    expect(reopened.pending()).toEqual(original);
    reopened.acceptConfirmed(
      receipt.id,
      confirmed.updatedAt,
      original.map((op) => op.op),
    );
    reopened.update(receipt.id, purchase(9000));
    await reopened.sync();
    expect((await client.get(receipt.id)).payload).toEqual(purchase(9000));
    expect(reopened.pending()).toEqual([]);
  } finally {
    db.close();
  }
});

it('can reuse the same scoped projection for reading progress without exposing private notes', async () => {
  const viewer = { participant: 'reader', seed: 'namespace' };
  const reading = {
    types: ['example.reading'],
    output: z.strictObject({ page: z.int() }),
    project(_type: string, value: unknown, subject: string) {
      const { reader, page } = z.object({ reader: z.string(), page: z.int() }).parse(value);
      return reader === subject ? { page } : undefined;
    },
  };
  const row = (reader: string, note: string) => ({
    id: reader,
    type: 'example.reading',
    data: JSON.stringify({ reader, page: 9, note }),
  });
  const items = await render(
    reading,
    [row('reader', 'private'), row('other', 'their note')],
    viewer,
  );
  expect(items).toEqual([{ page: 9, key: expect.any(String), revision: expect.any(String) }]);
  expect(await render(reading, [row('reader', 'another note')], viewer)).toEqual(items);
  await expect(
    render(
      { ...reading, project: () => ({ page: 9, private: 'hidden' }) },
      [row('reader', '')],
      viewer,
    ),
  ).rejects.toThrow();
});

it('bounds offline visibility by expiry and cannot restore an invalidated cache from a late response', async () => {
  const { reader, grant } = await trip();
  const db = new DatabaseSync(':memory:');
  try {
    const driver = sqliteDriver(db);
    const cache = new ProjectionCache(driver, grant, () => reader.projectionPage(), financialPage);
    await cache.refresh();
    const expired = new ProjectionCache(
      driver,
      { ...grant, expiresAt: Date.now() - 1 },
      () => reader.projectionPage(),
      financialPage,
    );
    expect(expired.read()).toBeUndefined();
    expect(cache.read()).toBeUndefined();
    let finish!: (page: unknown) => void;
    const late = new ProjectionCache(
      driver,
      grant,
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
      financialPage,
    );
    const pending = late.refresh();
    late.clear();
    finish(await reader.projectionPage());
    await expect(pending).rejects.toThrow('projection_unavailable');
    expect(late.read()).toBeUndefined();
  } finally {
    db.close();
  }
});

it('does not send a stale view if a purchase disappears during projection', async () => {
  const { platform, client, receipt, reader } = await trip();
  const all = platform.db.all.bind(platform.db);
  let changed = false;
  platform.db.all = async <T>(sql: string, ...args: Arg[]) => {
    const result = await all<T>(sql, ...args);
    if (!changed && sql.includes("json_extract(doc,'$.payload') AS data")) {
      changed = true;
      await client.revise(receipt, { deleted: true });
    }
    return result;
  };
  await expect(reader.projectionPage()).rejects.toMatchObject({ status: 409 });
  expect((await reader.projectionPage()).items).toEqual([]);
});

it('keeps visit snapshots independent of finance access in the same app and zone', async () => {
  const { client, transport, platform, zoneId, payer, binding, reader } = await trip();
  const purpose = 'places.visits.v1';
  await client.setProjectionPolicy(zoneId, purpose, true);
  const grant = await client.createProjectionGrant({
    purpose,
    bindingId: binding.id,
    appId: 'example.money',
  });
  const visits = new TupaClient(platform.origin, { accessToken: grant.token }, transport);
  const place = await client.create('tupa.place', {
    name: 'Harbour',
    location: { lat: 0, lng: 0 },
  });
  await client.create('tupa.visit', {
    visit: { placeId: place.id, participantId: payer, selected: true, day: '2026-12-20' },
  });
  const db = new DatabaseSync(':memory:');
  try {
    const cache = new ProjectionCache(
      sqliteDriver(db),
      grant,
      (cursor) => visits.projectionPage(cursor),
      visitPage,
    );
    await cache.refresh();
    expect(cache.read()?.items).toEqual([
      {
        place: 'Harbour',
        day: '2026-12-20',
        key: expect.any(String),
        revision: expect.any(String),
      },
    ]);
    await client.setProjectionPolicy(zoneId, purpose, false);
    await expect(cache.refresh()).rejects.toMatchObject({ status: 401 });
    expect(cache.read()).toBeUndefined();
    expect((await reader.projectionPage()).items).toHaveLength(1);
  } finally {
    db.close();
  }
});

it('restarts paging once on a snapshot change and never combines old and new pages', async () => {
  const { reader, client, grant, purchase, receipt } = await trip();
  const second = await client.create('tupa.purchase', purchase(2000));
  let current = receipt;
  const db = new DatabaseSync(':memory:');
  try {
    let firstPages = 0,
      editsLeft = 1;
    const cache = new ProjectionCache(
      sqliteDriver(db),
      grant,
      async (cursor) => {
        if (!cursor) firstPages++;
        if (cursor && editsLeft > 0) {
          editsLeft--;
          current = await client.revise(current, { patch: purchase(10000 - firstPages * 1000) });
        }
        return reader.projectionPage({ ...cursor, limit: 1 });
      },
      financialPage,
    );
    await cache.refresh();
    const complete = cache.read()!;
    expect(firstPages).toBe(2);
    expect(complete.stale).toBe(false);
    expect(complete.items.map((item) => item.spendingMinor).sort((a, b) => a - b)).toEqual([
      1000, 4500,
    ]);
    editsLeft = 2;
    await expect(cache.refresh()).rejects.toMatchObject({
      status: 409,
      message: 'snapshot_changed',
    });
    expect(firstPages).toBe(4);
    expect(cache.read()).toEqual({ ...complete, stale: true });
    await client.revise(second, { deleted: true });
    await cache.refresh();
    expect(cache.read()?.items.map((item) => item.spendingMinor)).toEqual([3000]);
    expect(cache.read()?.stale).toBe(false);
  } finally {
    db.close();
  }
});

it('atomically replaces only the reviewed split and requires fresh review after another edit', async () => {
  const { client, zoneId, platform, purchase, receipt } = await trip();
  const accountId = (await client.account()).id;
  const db = new DatabaseSync(':memory:');
  try {
    const open = () =>
      new OfflineReplica(sqliteDriver(db), { zoneId, origin: platform.origin, accountId }, client);
    const local = open();
    await local.sync();
    local.update(receipt.id, purchase(10000));
    const remote = await client.revise(receipt, { patch: purchase(8000) });
    await expect(local.sync()).rejects.toMatchObject({ status: 409 });
    const first = local.pending().map((change) => change.op);
    local.pauseRecord(receipt.id, first);
    local.update(receipt.id, purchase(9600));
    expect(() =>
      local.replaceReviewed(receipt.id, remote.updatedAt, first, purchase(9200)),
    ).toThrow('review_changed');
    const original = local.pending();
    const ops = original.map((change) => change.op);
    expect(() => local.replaceReviewed(receipt.id, receipt.updatedAt, ops, purchase(9200))).toThrow(
      'review_changed',
    );
    expect(() =>
      local.replaceReviewed(receipt.id, remote.updatedAt, ops, { purchase: {} }),
    ).toThrow();
    expect(local.pending()).toEqual(original);
    expect(local.get(receipt.id)?.payload).toEqual(purchase(9600));
    expect(local.paused()).toEqual([receipt.id]);
    const revised = open();
    revised.replaceReviewed(receipt.id, remote.updatedAt, ops, purchase(9200));
    expect(revised.paused()).toEqual([]);
    expect(revised.pending()).toHaveLength(1);
    expect(revised.pending()[0]!.expected).toBe(remote.updatedAt);
    expect(ops).not.toContain(revised.pending()[0]!.op);
    const later = await client.revise(remote, { patch: purchase(7000) });
    await expect(revised.sync()).rejects.toMatchObject({ status: 409 });
    expect(revised.confirmed(receipt.id)?.payload).toEqual(purchase(7000));
    expect(revised.get(receipt.id)?.payload).toEqual(purchase(9200));
    revised.replaceReviewed(
      receipt.id,
      later.updatedAt,
      revised.pending().map((change) => change.op),
      purchase(7800),
    );
    await revised.sync();
    expect((await client.get(receipt.id)).payload).toEqual(purchase(7800));
    expect(revised.pending()).toEqual([]);
  } finally {
    db.close();
  }
});
