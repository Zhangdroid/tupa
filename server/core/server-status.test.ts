import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CloudError } from '@tupa/sdk';
import { TupaClient } from '@tupa/sdk';
import { expect, it, vi } from 'vite-plus/test';
import { machine } from '../runtime/host';
import { fixture } from '../runtime/test-installation';
import { digest, type Host } from './platform';

const upload = async (client: TupaClient, words: string) =>
  client.upload(await digest(words), new TextEncoder().encode(words).buffer);
/** The host is read for each request, so a test can change what it says. */
const on = (platform: object, host: Host) => Object.assign(platform, { host });

it('tells the administrator about space, storage and what is set up', async () => {
  const { client, platform } = await fixture({ version: 1 }, { TUPA_RATES: 'off' });
  Object.assign(platform, { fileLimit: undefined });
  on(platform, {
    place: 'aws',
    disk: async () => ({ free: 40e9, total: 60e9 }),
  });
  const before = await client.serverStatus();
  expect(before).toMatchObject({
    place: 'aws',
    issues: [],
    disk: { free: 40e9, total: 60e9 },
    records: { name: 'SQLite', included: null },
    files: { state: 'untested', bytes: 0, count: 0 },
    account: { used: 0, quota: 1024 ** 3 },
  });
  expect(before.records.bytes).toBeGreaterThan(0);
  const service = (id: string) => before.services.find((one) => one.id === id);
  expect(service('weather')).toEqual({ id: 'weather', name: 'Open-Meteo', on: true });
  expect(service('rates')).toEqual({ id: 'rates', name: null, on: false });
  expect(service('photos')?.on).toBe(false);

  await upload(client, 'a letter');
  expect(await client.serverStatus()).toMatchObject({
    files: { state: 'ok', bytes: 8, count: 1 },
    account: { used: 8 },
  });
});

it('says what needs attention, the most urgent first', async () => {
  const { client, platform } = await fixture();
  await upload(client, 'a letter');
  await platform.db.run('UPDATE users SET quota=8');
  on(platform, {
    place: 'local',
    disk: async () => ({ free: 1e9, total: 500e9 }),
  });
  Object.assign(platform, {
    included: { records: (await client.serverStatus()).records.bytes! + 1 },
    fileLimit: undefined,
  });
  const { storage } = platform;
  const get = storage.get.bind(storage);
  storage.get = async () => {
    throw Error('private address of the storage');
  };
  const failing = await client.serverStatus();
  expect(failing.files.state).toBe('failing');
  expect(failing.issues).toEqual(['files_unavailable', 'disk_low', 'account_low', 'records_low']);
  expect(JSON.stringify(failing)).not.toContain('private');
  // A disk that is not there leaves an empty folder behind.
  storage.get = async () => null;
  expect((await client.serverStatus()).files.state).toBe('failing');
  storage.get = get;
  expect((await client.serverStatus()).issues).not.toContain('files_unavailable');
});

it('speaks of the disk, not of the account, when the disk is what holds the files back', async () => {
  const { client, platform } = await fixture();
  await upload(client, 'a letter');
  await platform.db.run('UPDATE users SET quota=8');
  on(platform, { place: 'local', disk: async () => ({ free: 3e9, total: 500e9 }) });
  Object.assign(platform, { fileLimit: async (stored: number) => stored + 1e9 });
  expect(await client.serverStatus()).toMatchObject({
    issues: ['disk_low'],
    account: { used: 8, quota: 1e9 + 8 },
  });
  // Nine tenths of a large disk may be in use while there is plenty of room.
  on(platform, { place: 'local', disk: async () => ({ free: 100e9, total: 1000e9 }) });
  await platform.db.run('UPDATE blobs SET size=900000000000');
  Object.assign(platform, { fileLimit: async (stored: number) => stored + 98e9 });
  expect((await client.serverStatus()).issues).not.toContain('account_low');
});

it('still answers when the host cannot say how full it is', async () => {
  const { client, platform } = await fixture();
  on(platform, {
    place: 'local',
    disk: async () => {
      throw Error('no disk');
    },
  });
  expect(await client.serverStatus()).toMatchObject({ disk: null, issues: [] });
});

it('tells nobody else', async () => {
  const { client, platform, transport } = await fixture();
  const status = (who: TupaClient) =>
    who.serverStatus().catch((error: unknown) => (error as CloudError).status);
  const guest = new TupaClient(platform.origin, undefined, transport);
  expect(await status(guest)).toBe(401);
  await guest.register('guest@example.test', 'only a disposable fixture');
  expect(await status(guest)).toBe(403);
  expect(await status(client)).toMatchObject({ version: 1 });
  const token = await transport(`${platform.origin}/v1/me/tokens`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${client.credentials.accessToken}`,
    },
    body: JSON.stringify({ label: 'Reader', scope: 'read' }),
  });
  const { token: accessToken } = (await token.json()) as { token: string };
  expect(await status(new TupaClient(platform.origin, { accessToken }, transport))).toBe(403);
});

it('reads the disk that holds the data, and takes only a plain name for the place', async () => {
  const root = mkdtempSync(join(tmpdir(), 'tupa-host-'));
  try {
    const host = machine(root);
    const { free, total } = await host.disk!();
    expect(host.place).toBe('local');
    expect(total).toBeGreaterThan(0);
    expect(free).toBeLessThanOrEqual(total);
    expect(() => machine(root, 'My house')).toThrow('invalid_place');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('bounds optional host measurements and falls back to the configured quota', async () => {
  const { client, platform } = await fixture();
  await platform.db.run('UPDATE users SET quota=17');
  const stuck = Promise.withResolvers<number>();
  const started = Promise.withResolvers<void>();
  on(platform, { place: 'local', disk: async () => ({ free: await stuck.promise, total: 100 }) });
  Object.assign(platform, {
    recordBytes: async () => stuck.promise,
    fileLimit: async () => {
      started.resolve();
      return stuck.promise;
    },
  });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const result = client.serverStatus();
    await started.promise;
    await vi.advanceTimersByTimeAsync(5100);
    stuck.resolve(60);
    expect(await result).toMatchObject({
      records: { bytes: null },
      disk: null,
      account: { quota: 17 },
    });
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    stuck.resolve(60);
    vi.useRealTimers();
  }
});

it('recognizes corruption even when storage returns the expected size', async () => {
  const { client, platform } = await fixture();
  await upload(client, 'photo');
  platform.storage.get = async () => new TextEncoder().encode('wrong').buffer;
  expect(await client.serverStatus()).toMatchObject({
    files: { state: 'failing' },
    issues: ['files_unavailable'],
  });
});

it('rechecks the administrator before releasing delayed host measurements', async () => {
  const { client, app, platform } = await fixture();
  on(platform, {
    place: 'local',
    disk: async () => {
      await platform.db.run('DELETE FROM sessions');
      return { free: 40e9, total: 60e9 };
    },
  });
  const response = await app.request('/v1/me/server', {
    headers: { Authorization: 'Bearer ' + client.credentials.accessToken },
  });
  expect(response.status).toBe(401);
  expect(await response.json()).toEqual({ error: 'invalid_token' });
});

it('reports independent backup and rehearsal receipts without paths or secrets', async () => {
  const { client, platform, transport } = await fixture();
  const guest = new TupaClient(platform.origin, undefined, transport);
  await expect(guest.recoveryStatus()).rejects.toMatchObject({ status: 401 });
  await guest.register('guest@example.test', 'only a disposable fixture');
  await expect(guest.checkServer()).rejects.toMatchObject({ status: 403 });
  await expect(guest.recoveryStatus()).rejects.toMatchObject({ status: 403 });
  expect((await client.recoveryStatus()).backup.state).toBe('unknown');
  const started = Date.now() - 37 * 3600000;
  on(platform, {
    place: 'local',
    receipt: async (name) =>
      name === 'backup' ? { state: 'verified', started, success: started } : { path: 'secret' },
  });
  expect(await client.recoveryStatus()).toEqual({
    backup: { state: 'stale', success: started },
    drill: { state: 'unreadable', success: null },
  });
  on(platform, {
    place: 'local',
    receipt: async () => ({ state: 'failed', started: Date.now(), success: started }),
  });
  expect((await client.recoveryStatus()).backup).toEqual({ state: 'failed', success: started });
});

it('checks multiple files and reports provider failure without sending queries', async () => {
  const { client, platform } = await fixture();
  await upload(client, 'first');
  await upload(client, 'a longer private file');
  const { observed } = await import('./health');
  await observed(platform, 'weather', async () => {
    throw Error('secret');
  }).catch(() => {});
  const report = await client.checkServer();
  expect(report).toMatchObject({ storage: true, database: true, sampled: 2, failed: 0 });
  expect(report.services).toContainEqual({ id: 'weather', state: 'failed' });
  expect(JSON.stringify(report)).not.toContain('secret');
  const read = platform.storage.get.bind(platform.storage);
  platform.storage.get = async (key) => {
    const data = await read(key);
    return data?.byteLength === 21 ? null : data;
  };
  expect((await client.checkServer()).failed).toBe(1);
  platform.storage.put = async () => {
    throw Error('private path');
  };
  expect((await client.checkServer()).storage).toBe(false);
});
