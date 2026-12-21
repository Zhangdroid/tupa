import { expect, it } from 'vite-plus/test';
import { TupaClient } from '@tupa/sdk';
import { createApp } from '../api/app';
import type { Platform } from '../core/platform';
import { fixture } from '../runtime/test-installation';

const bootstrap = 'the setup key of a disposable fixture';
const password = 'only a disposable fixture';

async function server(options: Partial<Platform>) {
  const { platform, client: owner } = await fixture();
  const app = createApp({ ...platform, registration: 'closed', bootstrap, ...options });
  const transport: typeof fetch = async (url, init) =>
    app.request(url instanceof URL ? url.href : (url as string), init);
  const open = () => new TupaClient(platform.origin, undefined, transport);
  const signedIn = open();
  signedIn.credentials = owner.credentials;
  const post = (path: string, body: unknown) =>
    app.request('/v1/auth/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  return { platform, owner: signedIn, open, post };
}

it('erases a sandbox and starts its setup again', async () => {
  const { platform, owner, open } = await server({ sandbox: true });
  expect(await open().setupState()).toEqual({ open: false, sandbox: true });
  await owner.create('tupa.note', { title: 'Old', content: '' });
  const data = new TextEncoder().encode('an old file').buffer;
  const hash = await crypto.subtle.digest('SHA-256', data);
  await owner.upload(Buffer.from(hash).toString('hex'), data);
  const [file] = await platform.db.all<{ key: string }>(
    "SELECT coalesce(storage_key,zone||'/'||hash) AS key FROM blobs",
  );
  expect(await platform.storage.get(file!.key)).toBeTruthy();

  const { ticket } = await owner.resetSandbox();
  expect(await platform.storage.get(file!.key)).toBeFalsy();
  for (const table of ['users', 'sessions', 'records', 'blobs'])
    expect(await platform.db.all(`SELECT 1 FROM ${table}`)).toEqual([]);
  expect(await open().setupState()).toEqual({ open: true, sandbox: true });

  const next = open();
  await next.register('next@example.test', password, { bootstrap: 'setup_' + ticket });
  expect(await next.account()).toMatchObject({ email: 'next@example.test', admin: true });
  await expect(owner.account()).rejects.toMatchObject({ status: 401 });
  await expect(
    open().register('late@example.test', password, { bootstrap: 'setup_' + ticket }),
  ).rejects.toMatchObject({ status: 403 });
});

it('lets only the owner or the setup key erase a sandbox', async () => {
  const { platform, owner, open, post } = await server({ sandbox: true });
  await expect(open().resetSandbox()).rejects.toMatchObject({ status: 401 });
  expect((await post('sandbox/reset', { bootstrap: 'wrong' })).status).toBe(403);
  await platform.db.run('UPDATE users SET admin=0');
  await expect(owner.resetSandbox()).rejects.toMatchObject({ status: 403 });
  expect(await platform.db.all('SELECT 1 FROM users')).toHaveLength(1);
  expect((await post('sandbox/reset', { bootstrap })).status).toBe(201);
  expect(await platform.db.all('SELECT 1 FROM users')).toEqual([]);
});

it('never erases a server that is not a sandbox', async () => {
  const { platform, owner, open, post } = await server({});
  expect(await open().setupState()).toEqual({ open: false, sandbox: false });
  await expect(owner.resetSandbox()).rejects.toMatchObject({ status: 404 });
  expect((await post('sandbox/reset', { bootstrap })).ok).toBe(false);
  expect(await platform.db.all('SELECT 1 FROM users')).toHaveLength(1);
});
