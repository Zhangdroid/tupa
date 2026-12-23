import { afterEach, expect, it, vi } from 'vite-plus/test';
import { TupaClient } from '@tupa/sdk';
import { day } from '../core/platform';
import { fixture } from '../runtime/test-installation';

const password = 'only a disposable fixture';
afterEach(() => {
  vi.useRealTimers();
});

async function shared() {
  const f = await fixture();
  const { deviceKey } = await f.client.rememberDevice({ label: 'iPhone' });
  // Each app on the device holds the same key and its own access token.
  const open = async () => {
    const app = new TupaClient(f.platform.origin, undefined, f.transport, () =>
      app.deviceSession(deviceKey),
    );
    app.credentials = await app.deviceSession(deviceKey);
    return app;
  };
  return { ...f, deviceKey: deviceKey!, open };
}

it('lets several apps share one sign-in without ending each other', async () => {
  const { client, deviceKey, open } = await shared();
  const [trip, photos] = await Promise.all([open(), open()]);
  await trip.create('tupa.note', { title: 'From Trip', content: '' });
  await photos.deviceSession(deviceKey);
  const again = await open();
  for (const app of [client, trip, photos, again])
    expect((await app.account()).email).toBe('owner@example.test');
  const { items } = await photos.loginSessions();
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ label: 'iPhone', current: true, deviceSessions: 1 });
});

it('signs in a browser by its cookie only, and never for another website', async () => {
  const { platform, transport, open } = await shared();
  const { code } = await (await open()).pairDevice();
  const claim = (site: string) =>
    transport(platform.origin + '/v1/auth/device/claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': site },
      body: JSON.stringify({ code, cookie: true }),
    });
  expect((await claim('cross-site')).status).toBe(403);
  // Neither the refusal nor a look at the name uses the code up.
  const reader = new TupaClient(platform.origin, undefined, transport);
  expect(await reader.previewDevice(code)).toMatchObject({ email: 'owner@example.test' });
  const claimed = await claim('same-origin');
  expect(Object.keys((await claimed.json()) as object)).toEqual(['expiresAt']);
  const cookie = claimed.headers.get('Set-Cookie')!;
  expect(cookie).toMatch(/^tupa_device=device_[0-9a-f]{64};.*HttpOnly.*SameSite=Strict/);
  const session = await transport(platform.origin + '/v1/auth/device/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie.split(';')[0]! },
    body: '{}',
  });
  expect(session.status).toBe(200);
  await expect(reader.previewDevice(code)).rejects.toMatchObject({ status: 400 });
});

it('ends the earlier sign-in of a browser that signs in with a code', async () => {
  const { platform, transport, open } = await shared();
  const maker = await open();
  const call = (path: string, Cookie: string, body: unknown = {}) =>
    transport(platform.origin + '/v1/auth/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie },
      body: JSON.stringify(body),
    });
  const cookieOf = (response: Response) => response.headers.get('Set-Cookie')!.split(';')[0]!;
  const claim = async (Cookie: string) =>
    call('device/claim', Cookie, { code: (await maker.pairDevice()).code, cookie: true });
  const first = cookieOf(await claim(''));
  const { accessToken } = (await (await call('device/session', first)).json()) as {
    accessToken: string;
  };
  // A code that does not work leaves the browser signed in.
  const unknown = { code: 'pair_' + '0'.repeat(64), cookie: true };
  expect((await call('device/claim', first, unknown)).status).toBe(400);
  expect((await call('device/session', first)).status).toBe(200);

  const second = cookieOf(await claim(first));
  expect((await call('device/session', first)).status).toBe(401);
  const Authorization = 'Bearer ' + accessToken;
  const old = await transport(platform.origin + '/v1/me', { headers: { Authorization } });
  expect(old.status).toBe(401);
  expect((await call('device/session', second)).status).toBe(200);
  // Only that browser: the computer that showed the code goes on.
  expect((await maker.account()).email).toBe('owner@example.test');
});

it('replaces the refresh token of the login it came from', async () => {
  const { client, platform, transport } = await fixture();
  const { refreshToken } = client.credentials;
  await client.rememberDevice();
  const old = new TupaClient(platform.origin, { accessToken: '0'.repeat(64) }, transport);
  old.credentials.refreshToken = refreshToken!;
  await expect(old.account()).rejects.toMatchObject({ status: 401 });
  await expect(client.rememberDevice()).resolves.toBeDefined();
});

it('keeps an active device signed in and ends an idle one', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
  const { open } = await shared();
  const trip = await open();
  for (let i = 0; i < 3; i++) {
    vi.advanceTimersByTime(60 * day);
    expect((await trip.account()).email).toBe('owner@example.test');
  }
  vi.advanceTimersByTime(91 * day);
  await expect(trip.account()).rejects.toMatchObject({ status: 401 });
});

it('ends every app when one signs out, the device is revoked or the password changes', async () => {
  for (const end of ['logout', 'revoke', 'device', 'password'] as const) {
    const { client, platform, transport, open } = await shared();
    const [trip, photos] = [await open(), await open()];
    const other = new TupaClient(platform.origin, undefined, transport);
    await other.login('owner@example.test', password);
    const { items } = await other.loginSessions();
    const target = items.find((item) => !item.current)!;
    if (end === 'logout') await trip.logout();
    if (end === 'revoke') await other.revokeSession(target.id);
    if (end === 'device')
      await transport(platform.origin + '/v1/me/devices/' + target.device, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer ' + other.credentials.accessToken },
      });
    if (end === 'password')
      await transport(platform.origin + '/v1/me/password', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + other.credentials.accessToken },
        body: JSON.stringify({ currentPassword: password, password: password + ' two' }),
      });
    for (const app of [client, trip, photos])
      await expect(app.account(), end).rejects.toMatchObject({ status: 401 });
    if (end !== 'password') await expect(other.account()).resolves.toBeDefined();
  }
});

it('does not treat a new access token as a recent login', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
  const { open } = await shared();
  await expect((await open()).enroll(password)).resolves.toBeDefined();
  vi.advanceTimersByTime(11 * 60 * 1000);
  await expect((await open()).enroll(password)).rejects.toThrow('recent_login_required');
});

it('accepts only a login, never a delegated token or another device session', async () => {
  const { platform, transport, open, deviceKey, post, client } = await shared();
  const trip = await open();
  await expect(trip.rememberDevice()).rejects.toThrow('login_required');
  const pat = await post('me/tokens', { scope: 'write' }, trip.credentials.accessToken);
  const agent = new TupaClient(platform.origin, { accessToken: pat.token }, transport);
  await expect(agent.rememberDevice()).rejects.toThrow('session_required');
  const wrong = new TupaClient(platform.origin, { accessToken: deviceKey }, transport);
  await expect(wrong.account()).rejects.toMatchObject({ status: 401 });
  await expect(client.deviceSession('device_' + '0'.repeat(64))).rejects.toThrow('invalid_token');
});

it('keeps the key in a cookie that scripts and other sites cannot use', async () => {
  const { client, platform, transport } = await fixture();
  const call = (path: string, headers: Record<string, string>, body: unknown = {}) =>
    transport(platform.origin + '/v1/auth/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  const Authorization = 'Bearer ' + client.credentials.accessToken;
  const response = await call('device', { Authorization }, { cookie: true });
  expect(await response.json()).toEqual({ expiresAt: expect.any(Number) });
  const header = response.headers.get('Set-Cookie')!;
  for (const part of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/v1/auth'])
    expect(header).toContain(part);
  const Cookie = header.split(';')[0]!;
  const opened = await call('device/session', { Cookie, 'Sec-Fetch-Site': 'same-origin' });
  expect(opened.status).toBe(200);
  expect(opened.headers.get('Set-Cookie')).toContain('tupa_device=');
  const { accessToken } = (await opened.json()) as { accessToken: string };
  for (const site of ['same-site', 'cross-site'])
    expect((await call('device/session', { Cookie, 'Sec-Fetch-Site': site })).status).toBe(403);
  // The cookie alone never reaches data.
  expect((await transport(platform.origin + '/v1/me', { headers: { Cookie } })).status).toBe(401);
  const out = await call('logout', { Cookie, Authorization: 'Bearer ' + accessToken });
  expect(out.headers.get('Set-Cookie')).toContain('Max-Age=0');
  const gone = await call('device/session', { Cookie });
  expect(gone.status).toBe(401);
  expect(gone.headers.get('Set-Cookie')).toContain('Max-Age=0');
});

it('signs in another device with a code that works once', async () => {
  const { client, platform, transport } = await shared();
  const phone = new TupaClient(platform.origin, undefined, transport);
  const { code } = await client.pairDevice();
  const attempts = await Promise.allSettled([
    phone.claimDevice(code, 'iPhone 2'),
    phone.claimDevice(code, 'iPhone 2'),
  ]);
  const [claimed, ...rest] = attempts.filter((attempt) => attempt.status === 'fulfilled');
  expect(rest).toEqual([]);
  phone.credentials = await phone.deviceSession(claimed!.value.deviceKey);
  expect((await phone.account()).email).toBe('owner@example.test');
  const { items } = await client.loginSessions();
  expect(new Set(items.map((item) => item.label))).toEqual(new Set(['iPhone', 'iPhone 2']));
  // Two devices, so signing out on one leaves the other signed in.
  await phone.logout();
  expect((await client.account()).email).toBe('owner@example.test');
});

it('refuses a pairing code after it expires or its device signs out', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
  for (const end of ['time', 'logout', 'password'] as const) {
    const { client, platform, transport } = await shared();
    const { code, expiresAt } = await client.pairDevice();
    if (end === 'time') vi.setSystemTime(expiresAt);
    if (end === 'logout') await client.logout();
    if (end === 'password') await platform.db.run("UPDATE users SET pass='changed'");
    const phone = new TupaClient(platform.origin, undefined, transport);
    await expect(phone.claimDevice(code)).rejects.toMatchObject({ status: 400 });
  }
});

it('does not count a scanned code as a recent login', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
  const { client, platform, transport, deviceKey } = await shared();
  vi.advanceTimersByTime(11 * 60 * 1000);
  client.credentials = await client.deviceSession(deviceKey);
  const phone = new TupaClient(platform.origin, undefined, transport);
  const { deviceKey: key } = await phone.claimDevice((await client.pairDevice()).code);
  phone.credentials = await phone.deviceSession(key);
  await expect(phone.enroll(password)).rejects.toMatchObject({ status: 403 });
});
