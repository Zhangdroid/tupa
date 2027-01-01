import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vite-plus/test';
import { TupaClient } from '@tupa/sdk';
import { OfflineReplica, sqliteDriver } from '@tupa/sdk/offline';
import { guestListener } from '../sharing/guest-listener';
import { fixture } from '../runtime/test-installation';

function path(url: RequestInfo | URL) {
  return new URL(url instanceof Request ? url.url : url).pathname;
}

it('checks the saved mark again if the server changes after pull and before POST', async () => {
  const { platform, client, transport } = await fixture();
  const { id: accountId, zoneId } = await client.account();
  const scope = { origin: platform.origin, accountId, zoneId };
  const db = new DatabaseSync(':memory:');
  let restore = false;
  const mobile = new TupaClient(platform.origin, client.credentials, async (url, init) => {
    if (restore && path(url) === '/v1/sync' && init?.method === 'POST') {
      await platform.db.run('UPDATE change_marks SET mark=lower(hex(randomblob(16)))');
    }
    return transport(url, init);
  });
  try {
    const phone = new OfflineReplica(sqliteDriver(db), scope, mobile);
    const note = phone.create('tupa.note', { title: 'original', content: '' });
    await phone.sync();
    restore = true;
    phone.update(note.id, { title: 'waiting' });
    const pending = phone.pending();
    await expect(phone.sync()).rejects.toMatchObject({ status: 409, message: 'history_changed' });
    expect(phone.pending()).toEqual(pending);
    expect((await client.get(note.id)).payload.title).toBe('original');
  } finally {
    db.close();
  }
});

it('holds the exact local edit if a restored zone reuses or passes the saved cursor', async () => {
  const { platform, client } = await fixture();
  const { id: accountId, zoneId } = await client.account();
  const scope = { origin: platform.origin, accountId, zoneId };
  const db = new DatabaseSync(':memory:');
  try {
    const open = () => new OfflineReplica(sqliteDriver(db), scope, client);
    const replica = open();
    const note = replica.create('tupa.note', { title: 'original', content: '' });
    await replica.sync();
    const { cursor } = replica.status();
    replica.update(note.id, { title: 'unsent' });
    const pending = replica.pending();
    const fork = open();
    // Replay even the same operation into a history that reused its sequence.
    await platform.db.batch([
      ['CREATE TEMP TABLE replay AS SELECT * FROM changes WHERE seq=?', cursor],
      ['DELETE FROM changes WHERE seq=?', cursor],
      ['INSERT INTO changes SELECT * FROM replay'],
      ['DROP TABLE replay'],
    ]);
    await expect(fork.sync()).rejects.toMatchObject({ status: 409, message: 'history_changed' });
    await client.update(note.id, { title: 'another branch' });
    await expect(open().sync()).rejects.toMatchObject({ status: 409, message: 'history_changed' });
    expect(open().status()).toEqual({ cursor, pending: 1 });
    expect(open().pending()).toEqual(pending);
    expect(open().get(note.id)?.payload.title).toBe('unsent');
    expect((await client.get(note.id)).payload.title).toBe('another branch');
  } finally {
    db.close();
  }
});

it('replays lost receipts once and merges the latest remote fields in the original zone', async () => {
  const { platform, client, transport } = await fixture();
  const { id: accountId, zoneId } = await client.account();
  const scope = { origin: platform.origin, accountId, zoneId };
  const other = await client.createZone('Other');
  let lose = true;
  const mobile = new TupaClient(platform.origin, { ...client.credentials }, async (url, init) => {
    const response = await transport(url, init);
    if (lose && init?.method === 'POST' && path(url) === '/v1/sync' && response.ok) {
      lose = false;
      throw Error('lost_response');
    }
    return response;
  });
  const db = new DatabaseSync(':memory:');
  try {
    const open = () => new OfflineReplica(sqliteDriver(db), scope, mobile.syncProvider(scope));
    const replica = open();
    const note = replica.create('tupa.note', { title: 'Draft', content: 'First' });
    replica.update(note.id, { content: 'Second' });
    mobile.credentials.zoneId = other.id;
    await expect(replica.sync()).rejects.toThrow('lost_response');
    expect(replica.status().pending).toBe(2);
    await client.update(note.id, { title: 'Remote' });
    const reopened = open();
    await reopened.sync();
    expect(reopened.get(note.id)?.payload).toEqual({ title: 'Remote', content: 'Second' });
    expect(reopened.status().pending).toBe(0);
    expect((await client.history(note.id)).items).toHaveLength(3);
    expect((await mobile.pull()).items).toHaveLength(0);
    reopened.delete(note.id);
    await reopened.sync();
    expect((await client.get(note.id)).deleted).toBe(true);
  } finally {
    db.close();
  }
});

it('refuses a mismatched account before sending queued edits and stops on a session switch', async () => {
  const { platform, client } = await fixture();
  const { id: accountId, zoneId } = await client.account();
  const scope = { origin: platform.origin, accountId, zoneId };
  const bound = client.syncProvider(scope);
  const db = new DatabaseSync(':memory:');
  try {
    const adapter = sqliteDriver(db);
    const wrong = { ...scope, accountId: 'wrong' };
    expect(() => new OfflineReplica(adapter, wrong, bound)).toThrow('scope_mismatch');
    expect(() => client.syncProvider({ ...scope, grantId: 'app' })).toThrow('invalid_scope');
    expect(() => client.syncProvider({ ...scope, origin: 'https://other.test' })).toThrow(
      'invalid_scope',
    );
    const replica = new OfflineReplica(adapter, wrong, client.syncProvider(wrong));
    replica.create('tupa.note', { title: 'Private', content: 'Hold' });
    await expect(replica.sync()).rejects.toThrow('account_mismatch');
    expect(replica.status().pending).toBe(1);
    expect((await client.pull()).items).toHaveLength(0);
    await bound.pull();
    client.credentials.accessToken = '';
    await expect(bound.pull()).rejects.toThrow('session_changed');
  } finally {
    db.close();
  }
});

it('pins sync retries across credential rotation and never overwrites a replacement session', async () => {
  const { platform, client, transport } = await fixture();
  const { id: accountId, zoneId } = await client.account();
  const scope = { origin: platform.origin, accountId, zoneId };
  const other = await client.createZone('Other');
  let expire = true;
  let switchAccount = false;
  const mobile = new TupaClient(platform.origin, { ...client.credentials }, async (url, init) => {
    if (expire && path(url) === '/v1/sync') {
      expire = false;
      return new Response(null, { status: 401 });
    }
    const res = await transport(url, init);
    if (path(url) === '/v1/auth/refresh') {
      if (switchAccount) mobile.credentials = { accessToken: 'replacement' };
      else mobile.credentials.zoneId = other.id;
    }
    return res;
  });
  const provider = mobile.syncProvider(scope);
  expect((await provider.pull()).zoneId).toBe(zoneId);
  expect(mobile.credentials.zoneId).toBe(other.id);
  expect(mobile.credentials.accessToken).not.toBe(client.credentials.accessToken);
  expire = true;
  switchAccount = true;
  await expect(provider.pull()).rejects.toThrow('session_changed');
  expect(mobile.credentials).toEqual({ accessToken: 'replacement' });
});

it('keeps a blocked create through restart while unrelated edits sync, then retries the same ID', async () => {
  const { platform, client } = await fixture();
  const { id: accountId, zoneId } = await client.account();
  const db = new DatabaseSync(':memory:');
  const open = () =>
    new OfflineReplica(sqliteDriver(db), { zoneId, origin: platform.origin, accountId }, client);
  try {
    const first = open();
    const data = new TextEncoder().encode('private fixture');
    const assetId = Buffer.from(await crypto.subtle.digest('SHA-256', data)).toString('hex');
    const doc = first.create('tupa.file', { title: 'Draft', assetId });
    const note = first.create('tupa.note', { title: 'Other', content: 'Can sync' });
    await expect(first.sync()).rejects.toMatchObject({ status: 422 });
    const [op] = first.pending();
    expect(() => first.pauseRecord(doc.id, ['wrong'])).toThrow('review_changed');
    first.pauseRecord(doc.id, [op!.op]);
    const replica = open();
    expect(replica.paused()).toEqual([doc.id]);
    replica.update(doc.id, { title: 'Revised' });
    await replica.sync();
    expect((await client.get(note.id)).payload).toEqual(note.payload);
    expect(replica.get(doc.id)?.payload.title).toBe('Revised');
    expect(replica.pending()).toHaveLength(2);
    expect(replica.pending()[0]).toEqual(op);
    expect(replica.status().pending).toBe(2);
    await client.upload(assetId, data.buffer);
    replica.resumeRecord(doc.id);
    await replica.sync();
    expect((await client.get(doc.id)).payload.title).toBe('Revised');
    expect(replica.paused()).toEqual([]);
    expect(replica.status().pending).toBe(0);
  } finally {
    db.close();
  }
});

it('retries durable attachments after lost PUT and sync responses in the original zone only', async () => {
  const { platform, client, transport } = await fixture();
  const { id: accountId, zoneId } = await client.account();
  const scope = { origin: platform.origin, accountId, zoneId };
  const other = await client.createZone('Other');
  let uploads = 0,
    writes = 0;
  const mobile = new TupaClient(platform.origin, { ...client.credentials }, async (url, init) => {
    const response = await transport(url, init);
    if (init?.method === 'PUT' && response.ok && ++uploads === 1) throw Error('lost_upload');
    if (init?.method === 'POST' && path(url) === '/v1/sync' && response.ok && ++writes === 1)
      throw Error('lost_sync');
    return response;
  });
  const dir = mkdtempSync(join(tmpdir(), 'tupa-attachments-'));
  const file = join(dir, 'local.db');
  let db = new DatabaseSync(file);
  try {
    const open = () => new OfflineReplica(sqliteDriver(db), scope, mobile);
    const initial = open();
    const data = new TextEncoder().encode('offline receipt');
    const original = data.slice().buffer;
    const creating = initial.createWithAsset('tupa.file', { title: 'Receipt' }, data.buffer);
    data.fill(0);
    const doc = await creating;
    const hash = doc.payload.assetId;
    if (typeof hash !== 'string') throw Error('missing_hash');
    await initial.createWithAsset('tupa.document', { title: 'Copy' }, original);
    expect(uploads).toBe(0);
    const pending = initial.pending();
    mobile.credentials.zoneId = other.id;
    await expect(initial.sync()).rejects.toThrow('lost_upload');
    expect(writes).toBe(0);
    db.close();
    db = new DatabaseSync(file);
    const reopened = open();
    expect(reopened.pending()).toEqual(pending);
    expect(reopened.pendingAsset(hash)).toEqual(original);
    expect(
      new OfflineReplica(sqliteDriver(db), { ...scope, zoneId: other.id }, mobile).pendingAsset(
        hash,
      ),
    ).toBeUndefined();
    await expect(reopened.sync()).rejects.toThrow('lost_sync');
    expect(reopened.pendingAsset(hash)).toEqual(original);
    await reopened.sync();
    expect(uploads).toBe(3);
    expect(reopened.pendingAsset(hash)).toBeUndefined();
    expect(reopened.status().pending).toBe(0);
    expect((await client.history(doc.id)).items).toHaveLength(1);
    expect(await client.download(hash)).toEqual(original);
    await expect(mobile.download(hash)).rejects.toMatchObject({ status: 404 });
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it('binds guest offline purchases to one contact, retaining edits through downgrade or revocation', async () => {
  const { app, client } = await fixture();
  const zone = await client.createZone('Holiday');
  client.credentials.zoneId = zone.id;
  const payer = await client.create('tupa.participant', { name: 'Owner' });
  const traveler = await client.create('tupa.participant', { name: 'Guest' });
  const invitation = await client.share(zone.id, 'Guest', 'edit');
  const listener = guestListener(app);
  let pushes = 0;
  const { remote, code, contact } = await TupaClient.accept(
    invitation.link,
    'Guest',
    async (url, init) => {
      if (path(url) === '/v1/sync' && init?.method === 'POST') pushes++;
      return listener.request(url instanceof URL ? url.href : url, init);
    },
  );
  await client.approve(contact, code!);
  const scope = remote.guestScope(contact, zone.id);
  expect(() => client.syncProvider(scope)).toThrow('invalid_scope');
  const db = new DatabaseSync(':memory:');
  try {
    const open = () => new OfflineReplica(sqliteDriver(db), scope, remote);
    const replica = open();
    await replica.sync();
    expect(replica.list()).toHaveLength(2);
    const purchase = replica.create('tupa.purchase', {
      purchase: {
        totalMinor: 500,
        day: '2027-03-13',
        currency: 'JPY',
        payer: traveler.id,
        shares: [{ participant: payer.id, minor: 500 }],
      },
    });
    await expect(
      replica.createWithAsset('tupa.file', { title: 'File' }, new ArrayBuffer(1)),
    ).rejects.toThrow('asset_upload_unsupported');
    const wrong = remote.guestScope(traveler.id, zone.id);
    const other = new OfflineReplica(sqliteDriver(db), wrong, remote);
    expect(other.list()).toEqual([]);
    await expect(other.sync()).rejects.toThrow('contact_mismatch');
    await client.grant(contact, zone.id, 'view');
    const reopened = open();
    await expect(reopened.sync()).rejects.toMatchObject({ status: 403 });
    expect(pushes).toBe(0);
    expect(reopened.pending()).toEqual(replica.pending());
    await client.grant(contact, zone.id, 'edit');
    await reopened.sync();
    expect(pushes).toBe(1);
    expect((await client.get(purchase.id)).updatedBy).toBe(contact);
    reopened.create('tupa.note', { title: 'Draft', content: 'Keep' });
    await client.revoke(contact, zone.id);
    await expect(reopened.sync()).rejects.toMatchObject({ status: 403 });
    expect(pushes).toBe(1);
    expect(open().status().pending).toBe(1);
    await remote.leave();
    await expect(reopened.sync()).rejects.toThrow('session_changed');
  } finally {
    db.close();
  }
});

it('discovers new trips across restarts and retries a lost zone receipt without duplicating a space', async () => {
  const { platform, client, transport } = await fixture();
  const account = { origin: platform.origin, accountId: (await client.account()).id };
  const db = new DatabaseSync(':memory:');
  let requests = 0,
    created = 0;
  const mobile = new TupaClient(platform.origin, { ...client.credentials }, async (url, init) => {
    requests++;
    const res = await transport(url, init);
    if (path(url).startsWith('/v1/zones/') && init?.method === 'PUT' && res.ok && ++created === 1)
      throw Error('lost_zone');
    return res;
  });
  try {
    const driver = sqliteDriver(db);
    expect(() =>
      OfflineReplica.newZone(driver, account, mobile, 'Trip', { type: 'tupa.trip', payload: {} }),
    ).toThrow();
    expect(OfflineReplica.localZones(driver, account)).toEqual([]);
    const create = () =>
      OfflineReplica.newZone(driver, account, mobile, 'Trip', {
        type: 'tupa.trip',
        payload: { title: 'Kyoto' },
      });
    const { scope, replica, record } = create();
    replica.create('tupa.task', { title: 'Pack' });
    const sameTitle = create();
    expect(requests).toBe(0);
    expect(OfflineReplica.localZones(driver, account)).toHaveLength(2);
    expect(OfflineReplica.localZones(driver, { ...account, accountId: 'another' })).toEqual([]);
    await expect(replica.sync()).rejects.toThrow('lost_zone');
    const pending = OfflineReplica.localZones(driver, account).find(
      (item) => item.zoneId === scope.zoneId,
    )!;
    expect(pending.pendingName).toBeTruthy();
    const reopened = new OfflineReplica(driver, { ...account, zoneId: pending.zoneId }, mobile);
    expect(reopened.status().pending).toBe(2);
    await reopened.sync();
    await sameTitle.replica.sync();
    expect(OfflineReplica.localZones(driver, account).every((row) => !row.pendingName)).toBe(true);
    expect((await client.zones()).items).toHaveLength(3);
    expect((await client.ownedRecords('tupa.trip')).items).toHaveLength(2);
    expect((await client.zoneRecords(scope.zoneId)).items.map((item) => item.id)).toContain(
      record.id,
    );
    expect(reopened.status().pending).toBe(0);
  } finally {
    db.close();
  }
});

it('locates a blocked record by batch position without including personal fields in the error', async () => {
  const { client, platform } = await fixture();
  const { id: accountId, zoneId } = await client.account();
  const db = new DatabaseSync(':memory:');
  try {
    const replica = new OfflineReplica(
      sqliteDriver(db),
      { origin: platform.origin, accountId, zoneId },
      client,
    );
    const before = replica.create('tupa.task', { title: 'Before' });
    const blocked = replica.create('tupa.file', {
      title: 'Private title',
      assetId: 'b'.repeat(64),
    });
    const after = replica.create('tupa.task', { title: 'After' });
    const original = replica.pending();
    const op = original[1]!.op;
    const sync = replica.sync();
    await expect(sync).rejects.toMatchObject({
      status: 422,
      failedOperation: { id: blocked.id, index: 1, op },
    });
    expect(await sync.catch((error: unknown) => JSON.stringify(error))).not.toContain(
      'Private title',
    );
    expect(replica.pending()).toEqual(original);
    replica.pauseRecord(blocked.id, [op]);
    await replica.sync();
    expect(replica.pending()).toEqual([original[1]]);
    expect((await client.history(before.id)).items).toHaveLength(1);
    expect((await client.get(after.id)).payload.title).toBe('After');
  } finally {
    db.close();
  }
});
