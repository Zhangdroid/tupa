import { demoPerson } from '@tupa/account/demo';
import { follow, staged } from './clock';
import { memoryObjects, startEngine } from './engine';
import { fill, signOutAll } from './library';
import { pack, placeholder } from './prepared';
import { fixed, situations } from './situations';
import { nameSources } from './world';

/*
 * Writes the library that a visitor starts with, through the interface that every app uses. It runs
 * while the demo is built, see `scripts/build-web.mjs`.
 */

const { origin, label } = placeholder;

export async function prepare(
  locale: string,
  { isEmpty = false, app = '/' }: { isEmpty?: boolean; app?: string } = {},
) {
  const noon = new Date();
  // At noon in UTC it is the same day almost everywhere. The fraction marks the stamps of the server.
  noon.setUTCHours(12, 0, 0, 500);
  follow(noon.getTime() - Date.now());
  const made = noon.getTime();
  nameSources(locale);
  const files: Record<string, string> = {};
  const objects = memoryObjects();
  const stored: string[] = [];
  const engine = await startEngine({
    origin,
    objects: {
      ...objects,
      storage: {
        ...objects.storage,
        put: async (key, body, ...rest) => {
          stored.push(key);
          await objects.storage.put(key, body, ...rest);
        },
      },
    },
    platform: fixed(origin, situations.everyday.platform),
  });
  await staged(async (set) => {
    set(noon);
    await fill({
      ...{ engine, set, locale, origin, isEmpty, app },
      onFile: (hash, name) => (files[hash] = name),
    });
  });
  const post = async <Result>(path: string, body: object, token?: string) => {
    const response = await engine.request(path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw Error(`${path}: ${response.status} ${await response.text()}`);
    return (await response.json()) as Result;
  };
  const { accessToken } = await post<{ accessToken: string }>('/v1/auth/login', demoPerson);
  const missing = stored.filter((key) => !files[key.split('/').at(-2) ?? '']);
  if (missing.length) throw Error(`No file of the site is behind ${missing.join()}.`);
  // Fills the search, as the timer of a real server does.
  for (let i = 0; i < 100; i++) {
    const { processed } = await post<{ processed?: number }>(
      '/v1/memory/process',
      { limit: 10 },
      accessToken,
    );
    if (!processed) break;
  }
  const { deviceKey } = await post<{ deviceKey: string }>(
    '/v1/auth/device',
    { label },
    accessToken,
  );
  const [alex] = await engine.platform.db.all<{ id: string }>(
    'SELECT id FROM users WHERE email=?',
    demoPerson.email,
  );
  await signOutAll(engine);
  const file = await pack(
    { made, ahead: -noon.getTimezoneOffset(), person: alex!.id, deviceKey, files },
    engine.save(),
  );
  engine.close();
  return file;
}
