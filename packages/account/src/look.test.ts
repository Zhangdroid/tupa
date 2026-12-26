import { expect, it } from 'vite-plus/test';
import { fixture } from '../../../server/runtime/test-installation';
import { firstFace } from './faces';
import type { Account } from './index';
import { latestLook, lookOf } from './look';
import { Preferences } from './preferences';

const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]).buffer;

it('knows the look of an account that changed on another device', async () => {
  const { client } = await fixture();
  const { id } = await client.account();
  const values = new Map<string, string>();
  const here = new Preferences(() => ({
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  }));
  let restored = 0;
  const account = {
    client,
    state: { status: 'signed-in', user: { id } },
    restore: () => (restored += 1),
  } as unknown as Account;
  const latest = () => latestLook(account, here);
  expect(await latest()).toEqual(lookOf(id));
  expect(lookOf(id)).toMatchObject({ id: firstFace(id), isChosen: false });

  const photo = await client.setAccountPhoto(jpeg);
  const pictured = await latest();
  expect(pictured).toMatchObject({ id: photo, isChosen: true });
  expect(pictured?.photo?.size).toBe(4);
  // The page asks again when it shows an earlier photo itself.
  expect(restored).toBe(1);

  // A face comes before the photo.
  await client.changeSettings({ face: '🦊' });
  expect(await latest()).toEqual({ id: '🦊', isChosen: true, face: '🦊', tint: 'warm' });
  // One that this device has just changed counts as well.
  here.set('face', '🐸');
  expect(await latest()).toMatchObject({ id: '🐸' });
  expect(await client.settings()).toEqual({ face: '🐸' });
});
