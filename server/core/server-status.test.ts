import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CloudError } from '@tupa/sdk';
import { TupaClient } from '@tupa/sdk';
import { expect, it } from 'vite-plus/test';
import { machine } from '../runtime/host';
import { fixture } from '../runtime/test-installation';
import { digest, type Host } from './platform';

const upload = async (client: TupaClient, words: string) =>
  client.upload(await digest(words), new TextEncoder().encode(words).buffer);
/** The host is read for each request, so a test can change what it says. */
const on = (platform: object, host: Host) => Object.assign(platform, { host });

it('tells the administrator about space, storage and what is set up', async () => {
  const { client, platform } = await fixture({ version: 1 }, { TUPA_RATES: 'off' });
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
    included: { records: (await client.serverStatus()).records.bytes! + 1 },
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
