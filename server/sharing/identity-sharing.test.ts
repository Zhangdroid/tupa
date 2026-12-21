import { guestHomes, reviewInvitation } from '@tupa/sdk/guest-homes';
import { TupaClient } from '@tupa/sdk';
import { guestListener } from './guest-listener';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { generateKeyPairSync, createHash, randomBytes, sign } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { isoCBOR } from '@simplewebauthn/server/helpers';
import { id, digest } from '../core/platform';
import { local } from '../storage/local';
import { createApp } from '../api/app';

// Exercise credentials on two independent homes, using real signing and password checks.
vi.setConfig({ testTimeout: 30000, hookTimeout: 30000 });
const origin = 'https://home.example';
const password = 'synthetic-test-passphrase';
const account = { email: 'home@example.test', password, bootstrap: 'test-setup-secret' };
let root: string,
  app: ReturnType<typeof createApp>,
  store: ReturnType<typeof local>,
  access: string,
  personal: string;
async function request(
  path: string,
  body?: unknown,
  token?: string,
  zone?: string,
  method = body === undefined ? 'GET' : 'POST',
  status = 200,
) {
  const res = await app.request(origin + '/v1/' + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(zone ? { 'X-Zone-Id': zone } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = res.status === 204 ? {} : await res.json();
  expect(res.status, path + ' ' + (data.error ?? '')).toBe(status);
  return data;
}
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'tupa-users-'));
  store = local(root, fileURLToPath(new URL('../storage/migrations', import.meta.url)));
  app = createApp({
    ...store,
    origin,
    registration: 'closed',
    bootstrap: account.bootstrap,
    passwordIterations: 100000,
    pepper: 'fixture',
  });
  const session = await request('auth/register', account, undefined, undefined, 'POST', 201);
  access = session.accessToken;
  personal = session.zoneId;
});
afterEach(() => {
  store.close();
  rmSync(root, { recursive: true, force: true });
});

it('keeps initial setup closed after deletion', async () => {
  await request(
    'auth/register',
    { ...account, email: 'second@example.test' },
    undefined,
    undefined,
    'POST',
    409,
  );
  await request('me', { password }, access, undefined, 'DELETE', 204);
  await request('auth/register', account, undefined, undefined, 'POST', 409);
});

const hash = (value: Buffer | string) => createHash('sha256').update(value).digest();
function authenticator() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const { x, y } = publicKey.export({ format: 'jwk' });
  const key = isoCBOR.encode(
    new Map<number, number | Uint8Array>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, Buffer.from(x!, 'base64url')],
      [-3, Buffer.from(y!, 'base64url')],
    ]),
  );
  const raw = randomBytes(32),
    ident = raw.toString('base64url');
  const header = { id: ident, rawId: ident, type: 'public-key', clientExtensionResults: {} };
  const rp = hash('home.example');
  const client = (type: string, challenge: string, site = origin) =>
    Buffer.from(JSON.stringify({ type, challenge, origin: site, crossOrigin: false }));
  return {
    create(challenge: string) {
      const authData = Buffer.concat([
        rp,
        Buffer.from([69]),
        Buffer.alloc(20),
        Buffer.from([0, raw.length]),
        raw,
        key,
      ]);
      const att = isoCBOR.encode(
        new Map<string, string | Uint8Array | Map<string, string>>([
          ['fmt', 'none'],
          ['attStmt', new Map<string, string>()],
          ['authData', authData],
        ]),
      );
      return {
        ...header,
        response: {
          clientDataJSON: client('webauthn.create', challenge).toString('base64url'),
          attestationObject: Buffer.from(att).toString('base64url'),
        },
      };
    },
    get(challenge: string, userHandle: string, site = origin, flags = 5) {
      const json = client('webauthn.get', challenge, site);
      const data = Buffer.concat([rp, Buffer.from([flags, 0, 0, 0, 0])]);
      return {
        ...header,
        response: {
          clientDataJSON: json.toString('base64url'),
          authenticatorData: data.toString('base64url'),
          userHandle,
          signature: sign('sha256', Buffer.concat([data, hash(json)]), privateKey).toString(
            'base64url',
          ),
        },
      };
    },
  };
}
it('verifies signed discoverable credentials, blocks replay, wrong origins and UV downgrade, then enforces both steps and recovery', async () => {
  const auth = authenticator(),
    prefix = 'auth/passkeys/';
  const start = await request(prefix + 'register/options', { password }, access);
  const create = { transaction: start.transaction, response: auth.create(start.options.challenge) };
  await request(prefix + 'register/verify', create, access, undefined, 'POST', 201);
  await request(prefix + 'register/verify', create, access, undefined, 'POST', 401);
  const verify = (tx: typeof start, expected: number, site = origin, flags = 5) =>
    request(
      prefix + 'login/verify',
      {
        transaction: tx.transaction,
        response: auth.get(tx.options.challenge, start.options.user.id, site, flags),
      },
      undefined,
      undefined,
      'POST',
      expected,
    );
  const direct = () => request(prefix + 'login/options', {});
  await verify(await direct(), 401, 'https://wrong.example');
  await verify(await direct(), 401, origin, 1);
  const login = await direct();
  const passkey = await verify(login, 200);
  await verify(login, 401);
  const { recoveryCodes } = await request(
    prefix + 'policy',
    { password, requireBoth: true },
    access,
  );
  expect(recoveryCodes).toHaveLength(6);
  await request(
    'auth/refresh',
    { refreshToken: passkey.refreshToken },
    undefined,
    undefined,
    'POST',
    401,
  );
  await verify(await direct(), 401);
  const second = () => request('auth/login', account, undefined, undefined, 'POST', 202);
  const pending = await second();
  expect(pending.accessToken).toBeUndefined();
  const full = await verify(pending, 200);
  await request(
    prefix + 'remove',
    { password, id: create.response.id },
    full.accessToken,
    undefined,
    'POST',
    409,
  );
  const recovery = await second();
  await request(
    prefix + 'recover',
    { transaction: recovery.transaction, code: recoveryCodes[0] },
    undefined,
    undefined,
    'POST',
    204,
  );
  await request(
    prefix + 'recover',
    { transaction: recovery.transaction, code: recoveryCodes[0] },
    undefined,
    undefined,
    'POST',
    401,
  );
  await request('me', undefined, full.accessToken, undefined, 'GET', 401);
  await verify(await direct(), 401);
  expect((await request('auth/login', account)).accessToken).toBeTruthy();
});
it('pairs once, checks each grant independently and blocks personal records, unrelated assets, resharing, AI and MCP', async () => {
  const zone = (await request('zones', { name: 'Trip' }, access, undefined, 'POST', 201)).id;
  const grant = { label: 'Friend', zoneId: zone };
  await request('shares', { ...grant, zoneId: personal }, access, undefined, 'POST', 403);
  const share = await request('shares', grant, access, undefined, 'POST', 201);
  const claim = { invitation: share.invitation, name: 'Visitor' };
  const guest = await request('shares/claim', claim, undefined, undefined, 'POST', 201);
  await request('shares/claim', claim, undefined, undefined, 'POST', 404);
  const token = guest.accessToken;
  await request('sync', undefined, token, zone, 'GET', 403);
  await request(
    'shares/' + share.id + '/approve',
    { code: guest.code },
    access,
    undefined,
    'POST',
    204,
  );
  expect((await request('shared', undefined, token)).items).toHaveLength(1);
  for (const path of ['sync', 'search', 'timeline'])
    await request(path, undefined, token, personal, 'GET', 403);
  const bytes = new TextEncoder().encode('image');
  const sha = await digest(bytes.buffer);
  for (const area of [personal, zone]) {
    const res = await app.request('/v1/assets/' + sha, {
      method: 'PUT',
      body: bytes,
      headers: { Authorization: 'Bearer ' + access, 'X-Zone-Id': area },
    });
    expect(res.status).toBe(201);
    const picture = await app.request('/v1/assets/' + sha, {
      headers: { Authorization: 'Bearer ' + token, 'X-Zone-Id': zone },
    });
    expect(picture.status).toBe(area === personal ? 404 : 200);
  }
  for (const path of ['assets/' + sha + '/downloads', 'ai/preview', 'sync', 'records', 'restore'])
    await request(path, {}, token, zone, 'POST', 403);
  await request('shares', grant, token, zone, 'POST', 401);
  expect(
    (
      await app.request('/mcp', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'X-Zone-Id': zone },
      })
    ).status,
  ).toBe(403);
  const update = (role: string) =>
    request(
      'shares/' + share.id + '/grants',
      { zoneId: zone, role },
      access,
      undefined,
      'POST',
      204,
    );
  await update('edit');
  const edit = {
    op: id(),
    id: id(),
    type: 'tupa.note',
    patch: { title: 'Trip', content: 'Draft' },
  };
  const feed = await request('sync', { operations: [edit] }, token, zone);
  expect(feed.items[0].updatedBy).toBe(guest.id);
  await update('view');
  await request('sync', { operations: [edit] }, token, zone, 'POST', 403);
  await request(
    'shares/' + share.id + '/grants/' + zone,
    undefined,
    access,
    undefined,
    'DELETE',
    204,
  );
  await request('records', undefined, token, zone, 'GET', 403);
  await update('view');
  await request('shares/' + share.id, undefined, access, undefined, 'DELETE', 204);
  await request('shared', undefined, token, undefined, 'GET', 401);
});
it('limits temporary links to a single read-only space and expires them', async () => {
  const zoneId = (await request('zones', { name: 'Album' }, access, undefined, 'POST', 201)).id;
  const args = { zoneId, label: 'Album', temporary: true };
  await request('shares', { ...args, role: 'edit' }, access, undefined, 'POST', 400);
  const invite = await request('shares', args, access, undefined, 'POST', 201);
  const guest = await request(
    'shares/claim',
    { invitation: invite.invitation, name: 'Guest' },
    undefined,
    undefined,
    'POST',
    201,
  );
  await request('sync', undefined, guest.accessToken, zoneId);
  await request(
    'shares/' + invite.id + '/grants',
    { zoneId, role: 'edit' },
    access,
    undefined,
    'POST',
    404,
  );
  await store.db.run('UPDATE contacts SET expires=0');
  await request('sync', undefined, guest.accessToken, zoneId, 'GET', 403);
});

it('rejects ambiguous invitation hosts before sending any claim', () => {
  const send = vi.fn<typeof fetch>();
  const suffix = '/share#' + 'a'.repeat(64);
  for (const host of [
    'http://example.org',
    'https://user@example.org',
    origin + '/..',
    origin + '?',
  ]) {
    expect(() => reviewInvitation(host + suffix, send)).toThrow();
  }
  expect(send).not.toHaveBeenCalled();
});

it('drops a completed guest read if that session changes while another home responds', async () => {
  const contact = id(),
    second = id();
  const make = (key: string) => ({ accessToken: 'guest_' + key.repeat(64) });
  let release!: () => void;
  const firstDone = new Promise<void>((resolve) => {
    release = resolve;
  });
  const first = new TupaClient(origin, make('a'), async () =>
    Response.json({
      id: contact,
      state: 'active',
      items: [{ zoneId: id(), name: 'Gone', role: 'edit', expires: Date.now() + 10000 }],
    }),
  );
  const read = first.shared.bind(first);
  vi.spyOn(first, 'shared').mockImplementation(async () => {
    const page = await read();
    release();
    return page;
  });
  const other = new TupaClient('https://other.example', make('b'), async () => {
    await firstDone;
    await new Promise((resolve) => setTimeout(resolve, 0));
    first.credentials = make('c');
    return Response.json({ id: second, state: 'pending', items: [] });
  });
  const result = await guestHomes([
    { remote: first, contact },
    { remote: other, contact: second },
  ]);
  expect(result[0]).toEqual({ origin, contact, state: 'unavailable', items: [] });
  expect(result[1]?.state).toBe('pending');
});

it('exchanges independent grants between two homes without forwarding either login', async () => {
  const second = local(
    join(root, 'friend'),
    fileURLToPath(new URL('../storage/migrations', import.meta.url)),
  );
  const remoteOrigin = 'https://second.example';
  try {
    const other = createApp({
      ...second,
      origin: remoteOrigin,
      registration: 'closed',
      bootstrap: account.bootstrap,
      passwordIterations: 100000,
      pepper: 'fixture',
    });
    const send =
      (instance: typeof app, host: string): typeof fetch =>
      async (url, init) => {
        const target = new URL(url instanceof Request ? url.url : url);
        expect(target.origin).toBe(host);
        return instance.request(target.href, init);
      };
    const home = new TupaClient(origin, { accessToken: access }, send(app, origin));
    const friend = new TupaClient(remoteOrigin, undefined, send(other, remoteOrigin));
    await friend.register(account.email, password, { bootstrap: account.bootstrap });
    const trip = await home.createZone('Weekend'),
      album = await friend.createZone('Camera');
    home.credentials.zoneId = trip.id;
    friend.credentials.zoneId = album.id;
    const item = await home.create('tupa.trip', { title: 'Beach' });
    const raw = new TextEncoder().encode('synthetic photo').buffer;
    const hash = await digest(raw);
    await friend.upload(hash, raw);
    const photo = await friend.create('tupa.photo', { assetId: hash });
    const one = await home.share(trip.id, 'Friend', 'edit');
    const two = await friend.share(album.id, 'Home');
    const receive =
      (instance: typeof app, host: string): typeof fetch =>
      async (url, init) => {
        const bearer = new Headers(init?.headers).get('Authorization');
        expect(bearer === null || bearer.startsWith('Bearer guest_')).toBe(true);
        return send(instance, host)(url, init);
      };
    const transport = vi.fn(receive(app, origin));
    const preview = reviewInvitation(one.link, transport);
    expect(JSON.parse(JSON.stringify(preview))).toEqual({ origin });
    await expect(preview.accept('Friend', { origin: remoteOrigin, confirm: true })).rejects.toThrow(
      'host_confirmation_required',
    );
    expect(transport).not.toHaveBeenCalled();
    const a = await preview.accept('Friend', { origin, confirm: true });
    await expect(preview.accept('Friend', { origin, confirm: true })).rejects.toThrow(
      'claim_started',
    );
    expect((await guestHomes([a]))[0]?.state).toBe('pending');
    const b = await TupaClient.accept(two.link, 'Home', receive(other, remoteOrigin));
    await home.approve(a.contact, a.code!);
    await friend.approve(b.contact, b.code!);
    const directory = await guestHomes([a, b]);
    expect(directory.map((row) => [row.origin, row.state, row.items[0]?.zoneId])).toEqual([
      [origin, 'active', trip.id],
      [remoteOrigin, 'active', album.id],
    ]);
    expect(JSON.stringify(directory)).not.toContain('guest_');
    await expect(guestHomes([a, a])).rejects.toThrow('invalid_guest_scope');
    await expect(guestHomes([{ ...a, remote: home }])).rejects.toThrow('invalid_guest_scope');
    const missing = new TupaClient(remoteOrigin, b.remote.credentials, async () => {
      throw Error('offline');
    });
    expect((await guestHomes([a, { ...b, remote: missing }])).map((row) => row.state)).toEqual([
      'active',
      'unavailable',
    ]);
    const sharedTrip = a.remote.inZone(trip.id),
      sharedAlbum = b.remote.inZone(album.id);
    await sharedTrip.update(item.id, { title: 'New date' });
    expect((await home.get(item.id)).payload.title).toBe('New date');
    expect((await b.remote.shared()).items[0]?.zoneId).toBe(album.id);
    const copy = await home.saveCopy(await sharedAlbum.get(photo.id), sharedAlbum);
    await friend.revoke(b.contact);
    expect((await guestHomes([a, b])).map((row) => row.state)).toEqual(['active', 'access_lost']);
    await expect(sharedAlbum.download(hash)).rejects.toThrow('share_unavailable');
    expect(copy.id).not.toBe(photo.id);
    expect(new Uint8Array(await home.download(hash))).toEqual(new Uint8Array(raw));
    expect((await sharedTrip.get(item.id)).payload.title).toBe('New date');
    await a.remote.leave();
    await expect(sharedTrip.pull()).rejects.toThrow('share_unavailable');
  } finally {
    second.close();
  }
});
it('keeps owner endpoints off the guest listener and link previews do not accept an invitation', async () => {
  const gate = guestListener(app);
  for (const path of [
    '/',
    '/v1/auth/login',
    '/v1/me',
    '/v1/shares',
    '/v1/records',
    '/mcp',
    '/health',
    '/openapi.json',
  ]) {
    expect(
      (await gate.request(path, { headers: { Authorization: 'Bearer ' + access } })).status,
    ).toBe(404);
  }
  const page = await gate.request('/share', { headers: { 'Accept-Language': 'zh-CN' } });
  expect(page.status).toBe(200);
  expect(page.headers.get('Cache-Control')).toBe('no-store');
  expect(page.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
  expect(await page.text()).toContain('接受邀请');
});

it('seals setup once and rejects expired and replayed setup tickets', async () => {
  const other = local(
    join(root, 'setup'),
    fileURLToPath(new URL('../storage/migrations', import.meta.url)),
  );
  try {
    app = createApp({ ...other, origin, registration: 'closed', bootstrap: account.bootstrap });
    const issue = () =>
      request('auth/setup', { bootstrap: account.bootstrap }, undefined, undefined, 'POST', 201);
    const register = (ticket: string, status: number) =>
      request(
        'auth/register',
        { ...account, bootstrap: 'setup_' + ticket },
        undefined,
        undefined,
        'POST',
        status,
      );
    const first = await issue();
    await other.db.run("UPDATE codes SET expires=0 WHERE kind='setup'");
    await register(first.ticket, 403);
    const second = await issue();
    await register(second.ticket, 201);
    await register(second.ticket, 403);
    await request(
      'auth/setup',
      { bootstrap: account.bootstrap },
      undefined,
      undefined,
      'POST',
      409,
    );
  } finally {
    other.close();
  }
});
