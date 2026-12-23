import { expect, it, vi } from 'vite-plus/test';
import { digest } from '../core/platform';
import { fixture } from '../runtime/test-installation';

async function file() {
  const base = await fixture();
  const data = new TextEncoder().encode('private photo').buffer;
  const hash = await digest(data);
  await base.client.upload(hash, data);
  const path = '/v1/assets/' + hash;
  const headers = { Authorization: 'Bearer ' + base.client.credentials.accessToken };
  const create = () => base.app.request(path + '/downloads', { method: 'POST', headers });
  const link = async () => {
    const response = await create();
    expect(response.status).toBe(201);
    return ((await response.json()) as { url: string }).url;
  };
  return { ...base, path, headers, create, link };
}

it('checks the issuing session when saving a temporary download', async () => {
  const {
    create,
    platform: { db },
  } = await file();
  const run = db.run.bind(db);
  db.run = async (sql, ...args) => {
    if (sql.includes('INSERT INTO downloads')) await run('DELETE FROM sessions');
    return run(sql, ...args);
  };
  expect((await create()).status).toBe(401);
  expect(await db.all('SELECT token FROM downloads')).toEqual([]);
});

it('withdraws links while account deletion waits for storage', async () => {
  const { app, platform, link } = await file();
  const url = await link();
  await platform.db.run('UPDATE users SET deleting=1');
  const get = vi.spyOn(platform.storage, 'get');
  expect((await app.request(url)).status).toBe(404);
  expect(get).not.toHaveBeenCalled();
});

it('discards the buffered file when its link expires during storage verification', async () => {
  const { app, platform, link } = await file();
  const url = await link();
  const get = platform.storage.get.bind(platform.storage);
  platform.storage.get = async (key) => {
    const body = await get(key);
    await platform.db.run('UPDATE downloads SET expires=0');
    return body;
  };
  const result = await app.request(url);
  expect(result.status).toBe(404);
  expect(await result.json()).toEqual({ error: 'download_not_found' });
});

it('closes a prepared range if the file is removed before release', async () => {
  const { app, platform, link } = await file();
  const url = await link();
  const cancel = vi.fn();
  platform.storage.streams!.openVerified = async () => {
    await platform.db.run('DELETE FROM blobs');
    return new ReadableStream<Uint8Array>({ cancel });
  };
  const result = await app.request(url, { headers: { Range: 'bytes=1-3' } });
  expect(result.status).toBe(404);
  expect(result.headers.get('content-range')).toBeNull();
  expect(cancel).toHaveBeenCalledOnce();
});

it('checks a personal session again after preparing the file', async () => {
  const { app, platform, path, headers } = await file();
  const get = platform.storage.get.bind(platform.storage);
  platform.storage.get = async (key) => {
    const body = await get(key);
    await platform.db.run('DELETE FROM sessions');
    return body;
  };
  expect((await app.request(path, { headers })).status).toBe(401);
});
