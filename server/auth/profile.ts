import { bodyLimit } from 'hono/body-limit';
import { photoLimit, userSettingsChange } from '@tupa/schemas/profile';
import type { Context } from 'hono';
import type { CloudApp } from '../api/types';
import { digest, requireThat, type Platform, type Statement } from '../core/platform';
import { input } from './validation';

const maxSettings = 200;

/** The formats every browser and phone can show. The bytes decide, not what a client says. */
export function photoType(data: Uint8Array) {
  const starts = (offset: number, ...expected: number[]) =>
    expected.every((byte, index) => data[offset + index] === byte);
  if (starts(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (starts(0, 0x52, 0x49, 0x46, 0x46) && starts(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  return undefined;
}

export function encode(data: Uint8Array) {
  let text = '';
  // One call cannot take an argument for every byte of a photo.
  for (let at = 0; at < data.length; at += 8192)
    text += String.fromCharCode(...data.subarray(at, at + 8192));
  return btoa(text);
}

export function photoResponse(c: Context, photo: { id: string; type: string; data: string }) {
  const data = Uint8Array.from(atob(photo.data), (letter) => letter.charCodeAt(0));
  return c.body(data, 200, {
    'Content-Type': photo.type,
    'X-Content-Type-Options': 'nosniff',
    ETag: `"${photo.id}"`,
  });
}

/** The photo and the choices that a person takes to every app and device. */
export function profileRoutes(me: CloudApp, platform: Platform) {
  const { db } = platform;
  const settings = async (user: string) => {
    const rows = await db.all<{ key: string; value: string }>(
      'SELECT key,value FROM user_settings WHERE user=? ORDER BY key',
      user,
    );
    return { settings: Object.fromEntries(rows.map(({ key, value }) => [key, value])) };
  };

  me.get('/settings', async (c) => c.json(await settings(c.get('principal').user)));

  me.patch('/settings', async (c) => {
    const { user, token } = c.get('principal');
    const change = input(userSettingsChange, await c.req.json().catch(() => null)).settings;
    const now = Date.now();
    await db.batch(
      Object.entries(change).map(([key, value]): Statement =>
        value === null
          ? ['DELETE FROM user_settings WHERE user=? AND key=?', user, key]
          : [
              // A session that ended meanwhile, or a full list, writes nothing.
              `INSERT INTO user_settings(user,key,value,updated)
                 SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM sessions WHERE token=?)
                 AND (SELECT count(*) FROM user_settings WHERE user=? AND key<>?)<?
                 ON CONFLICT(user,key) DO UPDATE SET value=excluded.value,updated=excluded.updated`,
              user,
              key,
              value,
              now,
              token,
              user,
              key,
              maxSettings,
            ],
      ),
    );
    const saved = await settings(user);
    requireThat(
      Object.entries(change).every(([key, value]) => (saved.settings[key] ?? null) === value),
      409,
      'settings_not_saved',
    );
    return c.json(saved);
  });

  me.get('/photo', async (c) => {
    const [photo] = await db.all<{ id: string; type: string; data: string }>(
      'SELECT id,type,data FROM user_photos WHERE user=?',
      c.get('principal').user,
    );
    requireThat(photo, 404, 'not_found');
    return photoResponse(c, photo);
  });

  me.put('/photo', async (c) => {
    const { user, token } = c.get('principal');
    const body = await c.req.arrayBuffer();
    const type = photoType(new Uint8Array(body));
    requireThat(type, 415, 'unsupported_photo');
    const photo = (await digest(body)).slice(0, 32);
    const saved = await db.run(
      `INSERT INTO user_photos(user,id,type,data,updated)
       SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM sessions WHERE token=?)
       ON CONFLICT(user) DO UPDATE SET id=excluded.id,type=excluded.type,
       data=excluded.data,updated=excluded.updated`,
      user,
      photo,
      type,
      encode(new Uint8Array(body)),
      Date.now(),
      token,
    );
    requireThat(saved, 401, 'invalid_token');
    return c.json({ photo });
  });

  me.delete('/photo', async (c) => {
    await db.run('DELETE FROM user_photos WHERE user=?', c.get('principal').user);
    return c.body(null, 204);
  });
}

/** A photo is far larger than any other account request. */
export const photoBodyLimit = bodyLimit({
  maxSize: photoLimit,
  onError: (c) => c.json({ error: 'photo_too_large' }, 413),
});
