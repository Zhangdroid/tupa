import { DatabaseSync } from 'node:sqlite';
import { TupaClient } from '@tupa/sdk';
import { OfflineReplica, sqliteDriver } from '@tupa/sdk/offline';
import { expect, it } from 'vite-plus/test';
import { digest } from '../core/platform';
import { fixture } from '../runtime/test-installation';

const appId = 'example.attach',
  type = appId + '.media';
const bytes = new TextEncoder().encode('attached document').buffer;

async function setup() {
  const base = await fixture();
  const { platform, client, transport } = base;
  const { zoneId, id: accountId } = await client.account();
  const scope = { origin: platform.origin, accountId, zoneId };
  const issue = async () => {
    await client.installApp({
      version: 2,
      appId,
      types: { [type]: { attachments: true } },
    });
    const grant = await client.createAppCredential(appId, { zoneId, assetTypes: [type] });
    const app = new TupaClient(platform.origin, { accessToken: grant.token }, transport);
    const revoke = () => client.revokeAppCredential(appId, grant.id);
    return { app, revoke };
  };
  return { ...base, scope, issue, hash: await digest(bytes), ...(await issue()) };
}

it('uploads the durable offline file before the record and keeps app proofs out of reinstallation', async () => {
  const { app, client, scope, hash, issue } = await setup();
  const db = new DatabaseSync(':memory:');
  try {
    const open = () => new OfflineReplica(sqliteDriver(db), scope, app.syncProvider(scope));
    const local = await open().createWithAsset(type, { mime: 'text/plain' }, bytes);
    expect(local.payload.assetId).toBe(hash);
    const reopened = open();
    await reopened.sync();
    expect(reopened.pending()).toHaveLength(0);
    expect((await client.get(local.id)).payload.assetId).toBe(hash);
    expect(new Uint8Array(await app.download(hash))).toEqual(new Uint8Array(bytes));
    expect((await client.authorizations()).apps[0]?.grants[0]).toMatchObject({
      assetTypes: [type],
    });
    await client.uninstallApp(appId);
    const replacement = await issue();
    await expect(replacement.app.download(hash)).rejects.toMatchObject({ status: 404 });
    expect(new Uint8Array(await client.download(hash))).toEqual(new Uint8Array(bytes));
  } finally {
    db.close();
  }
});

it('does not publish an upload when the owner revokes during storage', async () => {
  const { app, client, platform, revoke, hash } = await setup();
  const save = platform.storage.put.bind(platform.storage);
  platform.storage.put = async (key, body) => {
    await save(key, body);
    await revoke();
  };
  await expect(app.upload(hash, bytes)).rejects.toMatchObject({ status: 403 });
  await expect(client.download(hash)).rejects.toMatchObject({ status: 404 });
  expect(await platform.db.all('SELECT * FROM app_asset_uploads')).toEqual([]);
});

it('withholds bytes if the last record disappears during a read', async () => {
  const { app, client, platform, hash } = await setup();
  await app.upload(hash, bytes);
  const record = await app.create(type, { assetId: hash });
  const read = platform.storage.get.bind(platform.storage);
  platform.storage.get = async (key) => {
    const body = await read(key);
    await client.delete(record.id);
    return body;
  };
  await expect(app.download(hash)).rejects.toMatchObject({ status: 404 });
});
