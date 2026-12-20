import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { digest, id } from '../core/platform';
import type { Arg, Platform } from '../core/platform';
import { describe, expect, it } from 'vite-plus/test';
import { createApp } from '../api/app';
import { authenticate } from './routes';

const password = 'synthetic-test-passphrase';
const replacement = 'synthetic-replacement-passphrase';
const bootstrap = 'synthetic-registration-secret';
const owner = { email: 'owner@example.test', password, bootstrap, device: 'test-device' };

type Login = { accessToken: string; refreshToken: string; zoneId: string };
type PersonalToken = { token: string; id: string; scope: string; zoneId: string | null };

function setup(registration: Platform['registration'] = 'closed') {
  const sqlite = new DatabaseSync(':memory:');
  const migrations = new URL('../storage/migrations/', import.meta.url);
  for (const file of readdirSync(migrations)
    .filter((name) => name.endsWith('.sql'))
    .sort()) {
    sqlite.exec(readFileSync(new URL(file, migrations), 'utf8'));
  }
  const delivered: { email: string; kind: string; token: string }[] = [];
  const stored = new Map<string, ArrayBuffer>();
  const platform: Platform = {
    registration,
    bootstrap,
    db: {
      all<T>(sql: string, ...args: Arg[]) {
        return Promise.resolve(sqlite.prepare(sql).all(...args) as T[]);
      },
      run(sql, ...args) {
        return Promise.resolve(Number(sqlite.prepare(sql).run(...args).changes));
      },
      batch(statements) {
        sqlite.exec('BEGIN');
        try {
          for (const [sql, ...args] of statements) sqlite.prepare(sql).run(...args);
          sqlite.exec('COMMIT');
        } catch (error) {
          sqlite.exec('ROLLBACK');
          throw error;
        }
        return Promise.resolve();
      },
    },
    storage: {
      get: (key) => Promise.resolve(stored.get(key) ?? null),
      put: (key, body) => {
        stored.set(key, body);
        return Promise.resolve();
      },
      delete: (key) => {
        stored.delete(key);
        return Promise.resolve();
      },
    },
    deliver: (email, kind, token) => {
      delivered.push({ email, kind, token });
      return Promise.resolve();
    },
  };
  const app = createApp(platform);
  function request(method: string, path: string, body?: unknown, token?: string) {
    const headers = new Headers();
    if (body !== undefined) headers.set('Content-Type', 'application/json');
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return app.request(path, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function register(data = owner) {
    const response = await request('POST', '/v1/auth/register', data);
    expect(response.status).toBe(201);
    return (await response.json()) as Login;
  }
  return { platform, request, register, delivered, stored };
}

async function inviteSecond(request: ReturnType<typeof setup>['request'], access: string) {
  const email = 'other@example.test';
  const { token } = (await (
    await request('POST', '/v1/auth/invites', { email }, access)
  ).json()) as { token: string };
  const res = await request('POST', '/v1/auth/register', { email, password, invite: token });
  expect(res.status).toBe(201);
  return (await res.json()) as Login;
}

// Exercise real password hashing, including multiple reset and rotation steps.
describe('account authentication', { timeout: 30000 }, () => {
  it('blocks closed registration and initializes one admin with separate owned zones', async () => {
    const { request, register, platform } = setup();
    expect(
      (await request('POST', '/v1/auth/register', { email: owner.email, password })).status,
    ).toBe(403);
    const first = await register({ ...owner, email: ' Owner@Example.Test ' });
    const next = await inviteSecond(request, first.accessToken);
    expect(first.zoneId).not.toBe(next.zoneId);
    const result = await request('GET', '/v1/me', undefined, first.accessToken);
    expect(result.status).toBe(200);
    expect(result.headers.get('Cache-Control')).toBe('no-store');
    expect(await result.json()).toMatchObject({
      email: owner.email,
      admin: true,
      zoneId: first.zoneId,
    });
    await expect(authenticate(platform, next.accessToken)).resolves.toMatchObject({ admin: 0 });
    await expect(authenticate(platform, first.accessToken, next.zoneId)).rejects.toMatchObject({
      status: 404,
    });
    const [row] = await platform.db.all<{ token: string; refresh: string }>(
      'SELECT token,refresh FROM sessions WHERE token=?',
      await digest(first.accessToken),
    );
    expect(row?.refresh).toBe(await digest(first.refreshToken));
  });

  it('requires a pepper for the Workers password profile', async () => {
    const { request, register, platform } = setup();
    platform.passwordIterations = 100_000;
    expect((await request('POST', '/v1/auth/register', owner)).status).toBe(503);
    const pepper = 'synthetic-worker-pepper-for-testing';
    platform.pepper = pepper;
    await register();
    const [account] = await platform.db.all<{ pass: string }>(
      'SELECT pass FROM users WHERE email=?',
      owner.email,
    );
    expect(account?.pass.startsWith('pbkdf2-sha256+hmac-sha256$100000$')).toBe(true);
    platform.pepper = 'different-synthetic-worker-pepper';
    expect((await request('POST', '/v1/auth/login', owner)).status).toBe(401);
    platform.pepper = pepper;
    expect((await request('POST', '/v1/auth/login', owner)).status).toBe(200);
  });

  it('limits registration to single-use invites for their addressed email', async () => {
    const { request, register } = setup('invite');
    const admin = await register();
    const create = await request(
      'POST',
      '/v1/auth/invites',
      { email: 'recipient@example.test' },
      admin.accessToken,
    );
    expect(create.status).toBe(201);
    const { token } = (await create.json()) as { token: string };
    expect(
      (
        await request('POST', '/v1/auth/register', {
          email: 'other@example.test',
          password,
          invite: token,
        })
      ).status,
    ).toBe(403);
    const data = { email: 'recipient@example.test', password, invite: token };
    const outcomes = await Promise.all([
      request('POST', '/v1/auth/register', data),
      request('POST', '/v1/auth/register', data),
    ]);
    expect(outcomes.filter((response) => response.status === 201)).toHaveLength(1);
    expect((await request('POST', '/v1/auth/register', data)).status).toBe(403);
  });

  it('rotates both session tokens once and revokes a device without affecting the others', async () => {
    const { request, register } = setup();
    const session = await register();
    const body = { refreshToken: session.refreshToken };
    const responses = await Promise.all([
      request('POST', '/v1/auth/refresh', body),
      request('POST', '/v1/auth/refresh', body),
    ]);
    expect(responses.map((response) => response.status).sort((a, b) => a - b)).toEqual([200, 401]);
    const rotated = (await responses.find((response) => response.ok)?.json()) as Login;
    expect(rotated.zoneId).toBe(session.zoneId);
    expect((await request('GET', '/v1/me', undefined, session.accessToken)).status).toBe(401);
    const login = await request('POST', '/v1/auth/login', { ...owner, device: 'other-device' });
    expect(login.status).toBe(200);
    const other = (await login.json()) as Login;
    const devices = await request('GET', '/v1/me/devices', undefined, rotated.accessToken);
    expect(await devices.json()).toMatchObject({
      devices: expect.arrayContaining([
        expect.objectContaining({ id: 'test-device', current: true }),
        expect.objectContaining({ id: 'other-device', current: false }),
      ]),
    });
    expect(
      (await request('DELETE', '/v1/me/devices/other-device', undefined, rotated.accessToken))
        .status,
    ).toBe(204);
    expect(
      (await request('POST', '/v1/auth/refresh', { refreshToken: other.refreshToken })).status,
    ).toBe(401);
    expect((await request('POST', '/v1/auth/logout', undefined, rotated.accessToken)).status).toBe(
      204,
    );
    expect((await request('GET', '/v1/me', undefined, rotated.accessToken)).status).toBe(401);
  });

  it('defaults personal tokens to read scope and enforces optional ownership and zone restrictions', async () => {
    const { request, register, platform } = setup();
    const first = await register();
    const principal = await authenticate(platform, first.accessToken);
    const second = await inviteSecond(request, first.accessToken);
    const zone = id();
    await platform.db.run(
      'INSERT INTO zones(id,space,name) VALUES(?,?,?)',
      zone,
      principal.space,
      'Private',
    );
    const create = await request('POST', '/v1/me/tokens', { zoneId: zone }, first.accessToken);
    expect(create.status).toBe(201);
    const token = (await create.json()) as PersonalToken;
    expect(token).toMatchObject({ scope: 'read', zoneId: zone });
    await expect(authenticate(platform, token.token)).resolves.toMatchObject({
      zoneId: zone,
      scope: 'read',
    });
    await expect(authenticate(platform, token.token, first.zoneId)).rejects.toMatchObject({
      status: 403,
    });
    expect((await request('GET', '/v1/me/tokens', undefined, token.token)).status).toBe(403);
    expect(
      (await request('POST', '/v1/me/tokens', { zoneId: second.zoneId }, first.accessToken)).status,
    ).toBe(404);
    const list = await request('GET', '/v1/me/tokens', undefined, first.accessToken);
    expect(await list.text()).not.toContain(token.token);
    expect(
      (await request('DELETE', `/v1/me/tokens/${token.id}`, undefined, first.accessToken)).status,
    ).toBe(204);
    await expect(authenticate(platform, token.token)).rejects.toMatchObject({ status: 401 });
  });

  it('uses delivered codes once and revokes sessions and tokens on reset and password change', async () => {
    const { request, register, delivered } = setup();
    const session = await register();
    expect(
      (await request('POST', '/v1/auth/verify/request', undefined, session.accessToken)).status,
    ).toBe(202);
    const verification = delivered.find((message) => message.kind === 'verify');
    expect(verification?.email).toBe(owner.email);
    expect((await request('POST', '/v1/auth/verify', { token: verification?.token })).status).toBe(
      204,
    );
    expect((await request('POST', '/v1/auth/verify', { token: verification?.token })).status).toBe(
      400,
    );
    expect(
      await (await request('GET', '/v1/me', undefined, session.accessToken)).json(),
    ).toMatchObject({ verified: true });
    const token = (await (
      await request('POST', '/v1/me/tokens', {}, session.accessToken)
    ).json()) as PersonalToken;
    expect((await request('POST', '/v1/auth/reset/request', { email: owner.email })).status).toBe(
      202,
    );
    expect(
      (await request('POST', '/v1/auth/reset/request', { email: 'unknown@example.test' })).status,
    ).toBe(202);
    expect(delivered.filter((message) => message.kind === 'reset')).toHaveLength(1);
    const resetBody = {
      token: delivered.find((message) => message.kind === 'reset')?.token,
      password: replacement,
    };
    expect((await request('POST', '/v1/auth/reset', resetBody)).status).toBe(204);
    expect((await request('POST', '/v1/auth/reset', resetBody)).status).toBe(400);
    expect(
      (await request('POST', '/v1/auth/refresh', { refreshToken: session.refreshToken })).status,
    ).toBe(401);
    expect((await request('GET', '/v1/me', undefined, token.token)).status).toBe(401);
    expect((await request('POST', '/v1/auth/login', owner)).status).toBe(401);
    const login = await request('POST', '/v1/auth/login', {
      email: owner.email,
      password: replacement,
    });
    expect(login.status).toBe(200);
    const current = (await login.json()) as Login;
    expect(
      (await request('PATCH', '/v1/me', { name: 'New Name' }, current.accessToken)).status,
    ).toBe(200);
    const audit = await request('GET', '/v1/me/audit', undefined, current.accessToken);
    expect(await audit.json()).toMatchObject({
      events: expect.arrayContaining([
        expect.objectContaining({ action: 'password_updated' }),
        expect.objectContaining({ action: 'profile_updated' }),
      ]),
    });
    expect(
      (
        await request(
          'POST',
          '/v1/me/password',
          { currentPassword: replacement, password },
          current.accessToken,
        )
      ).status,
    ).toBe(204);
    expect((await request('GET', '/v1/me', undefined, current.accessToken)).status).toBe(401);
    expect((await request('POST', '/v1/auth/login', owner)).status).toBe(200);
  });

  it('rate limits repeated failed login attempts', async () => {
    const { request, platform } = setup();
    const email = 'absent@example.test';
    await platform.db.run(
      'INSERT INTO limits(key,count,expires) VALUES(?,?,?)',
      `login-email:${await digest(email)}`,
      9,
      Date.now() + 60_000,
    );
    expect((await request('POST', '/v1/auth/login', { email, password })).status).toBe(401);
    expect((await request('POST', '/v1/auth/login', { email, password })).status).toBe(429);
  });

  it('blocks deletion during an upload and supports retrying a failed storage purge', async () => {
    const { request, register, platform, stored } = setup();
    const session = await register();
    const other = await inviteSecond(request, session.accessToken);
    const key = `${session.zoneId}/${'b'.repeat(64)}`;
    const otherKey = `${other.zoneId}/${'a'.repeat(64)}`;
    stored.set(key, new ArrayBuffer(1));
    stored.set(otherKey, new ArrayBuffer(1));
    const lease = Date.now() + 60_000;
    await platform.db.run(
      'INSERT INTO asset_objects(key,zone,expires,pending) VALUES(?,?,?,1)',
      key,
      session.zoneId,
      lease,
    );
    const uploadId = id();
    const hash = 'b'.repeat(64);
    await platform.db.run(
      'INSERT INTO asset_uploads(id,zone,hash,size,expires) VALUES(?,?,?,?,?)',
      uploadId,
      session.zoneId,
      hash,
      1,
      lease,
    );
    await platform.db.run(
      'INSERT INTO asset_parts(upload,part,hash,storage_key) VALUES(?,?,?,?)',
      uploadId,
      0,
      hash,
      key,
    );
    const remove = () => request('DELETE', '/v1/me', { password }, session.accessToken);
    expect((await remove()).status).toBe(409);
    await platform.db.run('UPDATE asset_objects SET pending=0 WHERE key=?', key);
    const removeObject = platform.storage.delete.bind(platform.storage);
    platform.storage.delete = () => Promise.reject(new Error('synthetic storage failure'));
    expect((await remove()).status).toBe(503);
    expect((await request('GET', '/v1/me', undefined, session.accessToken)).status).toBe(401);
    platform.storage.delete = removeObject;
    expect((await remove()).status).toBe(204);
    expect(stored.has(key)).toBe(false);
    expect(stored.has(otherKey)).toBe(true);
    expect((await request('GET', '/v1/me', undefined, other.accessToken)).status).toBe(200);
  });
});
