import { expect, it, vi } from 'vite-plus/test';
import { fixture } from '../../../../server/runtime/test-installation';
import { Account, type AccountOptions } from './index';

const email = 'owner@example.test';
const password = 'only a disposable fixture';

/** One browser: a cookie jar, storage and a channel shared by its open apps. */
async function browser() {
  const { app, platform } = await fixture();
  let cookie = '';
  let connected = true;
  const asked: string[] = [];
  const transport: typeof fetch = async (url, init) => {
    if (!connected) throw new TypeError('fetch failed');
    const target = new URL(url instanceof Request ? url.url : url);
    asked.push(target.pathname);
    const headers = new Headers(init?.headers);
    if (cookie && target.pathname.startsWith('/v1/auth')) headers.set('Cookie', cookie);
    const response = await app.request(target.href, { ...init, headers });
    const set = response.headers.get('Set-Cookie');
    if (set) cookie = set.includes('Max-Age=0') ? '' : set.split(';')[0]!;
    return response;
  };
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
  const tabs = new Set<EventTarget>();
  const open = () => {
    const target = new EventTarget();
    tabs.add(target);
    const channel = {
      postMessage: () => {
        for (const tab of tabs) if (tab !== target) tab.dispatchEvent(new Event('message'));
      },
      addEventListener: target.addEventListener.bind(target),
      close: () => void tabs.delete(target),
    } as unknown as NonNullable<AccountOptions['channel']>;
    return new Account({ origin: platform.origin, transport, storage, channel, label: 'Browser' });
  };
  return { open, values, platform, asked, connect: (value: boolean) => (connected = value) };
}
const status = (account: Account) => account.state.status;

it('signs in every open app and every app opened later', async () => {
  const { open, values } = await browser();
  const [trip, photos] = [open(), open()];
  await Promise.all([trip.restore(), photos.restore()]);
  expect([status(trip), status(photos)]).toEqual(['signed-out', 'signed-out']);
  await trip.signIn({ email, password });
  await expect.poll(() => status(photos)).toBe('signed-in');
  const later = open();
  await later.restore();
  expect(later.state).toMatchObject({ status: 'signed-in', offline: false, user: { email } });
  const note = await later.client.create('tupa.note', { title: 'Shared', content: '' });
  expect((await photos.client.get(note.id)).id).toBe(note.id);
  expect([...values.values()].join()).not.toMatch(/[0-9a-f]{64}/);
});

it('signs out every open app', async () => {
  const { open } = await browser();
  const [trip, photos] = [open(), open()];
  await trip.signIn({ email, password });
  await expect.poll(() => status(photos)).toBe('signed-in');
  await photos.signOut();
  await expect.poll(() => status(trip)).toBe('signed-out');
  await expect(trip.client.account()).rejects.toMatchObject({ status: 401 });
});

it('erases the kept answers of the server with the sign-out', async () => {
  const erased: string[] = [];
  vi.stubGlobal('indexedDB', { deleteDatabase: (name: string) => void erased.push(name) });
  try {
    const { open } = await browser();
    const account = open();
    await account.signIn({ email, password });
    const { state } = account;
    expect(erased).toEqual([]);
    await account.signOut();
    expect(erased).toEqual([`tupa.answers.${state.status === 'signed-in' && state.user.id}`]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('starts offline as the last person and recovers with the next request', async () => {
  const { open, connect } = await browser();
  await open().signIn({ email, password });
  connect(false);
  const trip = open();
  await trip.restore();
  expect(trip.state).toMatchObject({ status: 'signed-in', offline: true, user: { email } });
  await expect(trip.signOut()).rejects.toThrow('fetch failed');
  expect(status(trip)).toBe('signed-in');
  connect(true);
  await trip.client.account();
  await expect.poll(() => trip.state).toMatchObject({ status: 'signed-in', offline: false });
});

it('renews expired access without interrupting a running sync', async () => {
  const { open, platform } = await browser();
  const trip = open();
  await trip.signIn({ email, password });
  if (trip.state.status !== 'signed-in') throw Error('not signed in');
  const { id: accountId, zoneId } = trip.state.user;
  const sync = trip.client.syncProvider({ origin: platform.origin, accountId, zoneId });
  await sync.pull();
  await platform.db.run("UPDATE sessions SET expires=0 WHERE scope='session'");
  await trip.restore();
  await expect(sync.pull()).resolves.toMatchObject({ zoneId });
});

it("never sends one person's requests as another person", async () => {
  const { open, platform } = await browser();
  const trip = open();
  await trip.signIn({ email, password });
  trip.close();
  const photos = open();
  await photos.client.register('second@example.test', password);
  await photos.client.rememberDevice({ cookie: true });
  await platform.db.run("UPDATE sessions SET expires=0 WHERE scope='session'");
  await expect(trip.client.create('tupa.note', { title: 'Private', content: '' })).rejects.toThrow(
    'account_changed',
  );
  await expect.poll(() => trip.state).toMatchObject({ user: { email: 'second@example.test' } });
});

it('reports a wrong password and stays signed out', async () => {
  const { open } = await browser();
  const trip = open();
  await trip.restore();
  await expect(trip.signIn({ email, password: 'wrong' })).rejects.toThrow('invalid_credentials');
  expect(status(trip)).toBe('signed-out');
});

it('signs in again before a change that needs a recent login', async () => {
  const { open, platform } = await browser();
  const [account, lost] = [open(), open()];
  await account.signIn({ email, password });
  await platform.db.run('UPDATE sessions SET created=created-11*60*1000');
  const [code] = await account.createRecoveryCodes(password);
  await expect(account.createRecoveryCodes('wrong')).rejects.toMatchObject({ status: 401 });
  await lost.recover({ email, code: code! });
  expect(lost.state).toMatchObject({ status: 'signed-in', user: { email } });
  await expect(lost.recover({ email, code: code! })).rejects.toMatchObject({ status: 401 });
});

it('shows a new name and photo in every open app, and offline', async () => {
  const { open, connect } = await browser();
  const [trip, photos] = [open(), open()];
  await trip.signIn({ email, password });
  await expect.poll(() => status(photos)).toBe('signed-in');
  const user = (account: Account) =>
    account.state.status === 'signed-in' ? account.state.user : undefined;
  expect(user(trip)?.photo).toBeNull();
  await trip.rename('Ada');
  await expect.poll(() => user(photos)?.name).toBe('Ada');
  const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 1, 2])], { type: 'image/jpeg' });
  await trip.setPhoto(jpeg);
  const { photo } = user(trip)!;
  expect(photo?.url).toBe('data:image/jpeg;base64,/9j/AQI=');
  await expect.poll(() => user(photos)?.photo).toEqual(photo);
  connect(false);
  const later = open();
  await later.restore();
  expect(user(later)?.photo).toEqual(photo);
  connect(true);
  await photos.removePhoto();
  await expect.poll(() => user(trip)?.photo).toBeNull();
});

it('changes the password after checking the old one', async () => {
  const { open } = await browser();
  const account = open();
  await account.signIn({ email, password });
  await expect(account.changePassword('another fixture', 'wrong')).rejects.toThrow(
    'invalid_credentials',
  );
  await account.changePassword('another fixture', password);
  expect(status(account)).toBe('signed-in');
  await account.signOut();
  await expect(account.signIn({ email, password })).rejects.toThrow('invalid_credentials');
  await account.signIn({ email, password: 'another fixture' });
  expect(status(account)).toBe('signed-in');
});

it('deletes the account with the password, in every open app', async () => {
  const { open, values, platform } = await browser();
  const [trip, photos] = [open(), open()];
  await trip.signIn({ email, password });
  await expect.poll(() => status(photos)).toBe('signed-in');
  await trip.client.create('tupa.note', { title: 'Mine', content: '' });
  await expect(trip.deleteAccount('wrong')).rejects.toThrow('invalid_credentials');
  expect(status(trip)).toBe('signed-in');
  await trip.deleteAccount(password);
  expect(status(trip)).toBe('signed-out');
  await expect.poll(() => status(photos)).toBe('signed-out');
  expect(values.size).toBe(0);
  const count = async (table: string) =>
    (await platform.db.all<{ n: number }>(`SELECT count(*) AS n FROM ${table}`))[0]!.n;
  expect([await count('users'), await count('zones'), await count('records')]).toEqual([0, 0, 0]);
  await expect(trip.signIn({ email, password })).rejects.toThrow('invalid_credentials');
});

it('opens as the last person while a slow server is still asked, and asks once', async () => {
  const { open, asked } = await browser();
  await open().signIn({ email, password });
  asked.length = 0;
  const trip = open();
  const restored = trip.restore();
  expect(trip.state).toMatchObject({ status: 'signed-in', offline: true, asking: true });
  await Promise.all([restored, trip.client.inventory()]);
  expect(trip.state).toMatchObject({ status: 'signed-in', offline: false, user: { email } });
  expect(trip.state).not.toHaveProperty('asking');
  expect(asked.toSorted()).toEqual(['/v1/auth/device/session', '/v1/me', '/v1/me/data']);
});

it('says that the server is there only once requests can use the sign-in', async () => {
  const { open } = await browser();
  await open().signIn({ email, password });
  const trip = open();
  const asked: Promise<unknown>[] = [];
  trip.subscribe(() => {
    // The settings ask for this as soon as they can, and it can't ask for access itself.
    if (trip.state.status === 'signed-in' && !trip.state.offline)
      asked.push(trip.client.passkeys());
  });
  await trip.restore();
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  await Promise.all(asked);
});

it('leaves the last person when their sign-in was ended elsewhere', async () => {
  const { open, platform } = await browser();
  await open().signIn({ email, password });
  await platform.db.run('DELETE FROM sessions');
  const trip = open();
  await trip.restore();
  expect(trip.state).toEqual({ status: 'signed-out' });
});
