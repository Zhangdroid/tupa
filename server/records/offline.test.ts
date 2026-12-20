import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vite-plus/test';
import { TupaClient } from '@tupa/sdk';
import { OfflineReplica, sqliteDriver } from '@tupa/sdk/offline';
import { fixture } from '../runtime/test-installation';

function path(url: RequestInfo | URL) {
  return new URL(url instanceof Request ? url.url : url).pathname;
}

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
