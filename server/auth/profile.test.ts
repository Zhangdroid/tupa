import { expect, it } from 'vite-plus/test';
import { fixture } from '../runtime/test-installation';

const jpeg = (size = 40_000, last = 1) => {
  const data = new Uint8Array(size).map((_, index) => index % 251);
  data.set([0xff, 0xd8, 0xff, 0xe0]);
  data[size - 1] = last;
  return data.buffer;
};

it('keeps one photo with the account and gives every new one another name', async () => {
  const { client } = await fixture();
  expect((await client.account()).photo).toBeNull();
  await expect(client.accountPhoto()).rejects.toMatchObject({ status: 404 });
  const first = await client.setAccountPhoto(jpeg());
  expect((await client.account()).photo).toBe(first);
  const second = await client.setAccountPhoto(jpeg(40_000, 2));
  expect(second).not.toBe(first);
  const photo = await client.accountPhoto();
  expect(photo.type).toBe('image/jpeg');
  expect(new Uint8Array(await photo.arrayBuffer())).toEqual(new Uint8Array(jpeg(40_000, 2)));
  await client.removeAccountPhoto();
  expect((await client.account()).photo).toBeNull();
});

it('refuses a photo that is too large or no image, whatever the client calls it', async () => {
  const { client, app } = await fixture();
  await expect(client.setAccountPhoto(jpeg(256 * 1024 + 1))).rejects.toMatchObject({ status: 413 });
  const page = new TextEncoder().encode('<svg onload="alert(1)">').buffer;
  await expect(client.setAccountPhoto(page)).rejects.toMatchObject({ status: 415 });
  const large = await app.request('/v1/me', {
    method: 'PATCH',
    headers: { Authorization: 'Bearer ' + client.credentials.accessToken },
    body: new Uint8Array(17 * 1024),
  });
  expect(large.status).toBe(413);
});

it('changes only the named settings, and null follows the device again', async () => {
  const { client } = await fixture();
  expect(await client.settings()).toEqual({});
  await client.changeSettings({ language: 'en', colors: 'dark', 'trip.map': 'apple' });
  const after = { colors: 'light', 'trip.map': 'apple' };
  expect(await client.changeSettings({ language: null, colors: 'light' })).toEqual(after);
  expect(await client.settings()).toEqual(after);
  await expect(client.changeSettings({ 'Not a key': 'x' })).rejects.toMatchObject({ status: 400 });
  await expect(client.changeSettings({ colors: 'x'.repeat(257) })).rejects.toMatchObject({
    status: 400,
  });
});

it('says so when there is no room for another setting, and still changes the ones there', async () => {
  const { client } = await fixture();
  for (let page = 0; page < 4; page++)
    await client.changeSettings(
      Object.fromEntries(Array.from({ length: 50 }, (_, n) => [`app.key${page * 50 + n}`, 'on'])),
    );
  await expect(client.changeSettings({ colors: 'dark' })).rejects.toMatchObject({ status: 409 });
  expect(await client.changeSettings({ 'app.key7': 'off' })).toMatchObject({ 'app.key7': 'off' });
});

it('keeps photos and settings from other people and from access tokens', async () => {
  const { client, platform, app, post } = await fixture();
  await client.setAccountPhoto(jpeg());
  await client.changeSettings({ colors: 'dark' });
  const { token } = await post('me/tokens', { scope: 'write' });
  const other = await app.request('/v1/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'other@example.test', password: 'another fixture' }),
  });
  const stranger = ((await other.json()) as { accessToken: string }).accessToken;
  const get = (path: string, bearer: string) =>
    app.request('/v1/me/' + path, { headers: { Authorization: 'Bearer ' + bearer } });
  expect((await get('photo', stranger)).status).toBe(404);
  expect(await (await get('settings', stranger)).json()).toEqual({ settings: {} });
  expect((await get('photo', token)).status).toBe(403);
  expect((await get('settings', token)).status).toBe(403);
  await platform.db.run("DELETE FROM users WHERE email='owner@example.test'");
  expect(await platform.db.all('SELECT user FROM user_photos')).toEqual([]);
  expect(await platform.db.all('SELECT user FROM user_settings')).toEqual([]);
});
