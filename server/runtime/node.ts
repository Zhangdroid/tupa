import { guestListener } from '../sharing/guest-listener';
import { serve } from '@hono/node-server';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { random, type Platform } from '../core/platform';
import { local } from '../storage/local';
import { createApp } from '../api/app';
const root = resolve(process.env.TUPA_DATA || '.tupa-cloud');
const store = local(root, resolve('server/storage/migrations'));
const path = join(root, 'bootstrap');
if (!process.env.TUPA_BOOTSTRAP && !existsSync(path))
  writeFileSync(path, random(), { mode: 0o600, flag: 'wx' });
const registration = process.env.TUPA_REGISTRATION;
const platform: Platform = {
  ...store,
  shareOrigin: process.env.TUPA_SHARE_ORIGIN,
  origin: process.env.TUPA_ORIGIN || 'http://localhost:' + (process.env.PORT || '8787'),
  registration: registration === 'open' || registration === 'invite' ? registration : 'closed',
  bootstrap: process.env.TUPA_BOOTSTRAP || readFileSync(path, 'utf8').trim(),
  async deliver(email, kind, token) {
    const dir = join(root, 'outbox');
    mkdirSync(dir, { mode: 0o700, recursive: true });
    writeFileSync(join(dir, random() + '.json'), JSON.stringify({ email, kind, token }), {
      mode: 0o600,
      flag: 'wx',
    });
  },
};
const app = createApp(platform);
const server = serve(
  {
    fetch: app.fetch,
    hostname: process.env.TUPA_HOST || '127.0.0.1',
    port: Number(process.env.PORT || 8787),
  },
  (info) => console.log('Tupa Cloud listening on port ' + info.port),
);
const listeners = [server];
if (process.env.TUPA_GUEST_PORT) {
  const share = new URL(process.env.TUPA_SHARE_ORIGIN ?? '');
  if (
    share.protocol !== 'https:' ||
    share.origin !== process.env.TUPA_SHARE_ORIGIN ||
    share.origin === platform.origin
  )
    throw Error('Provide a distinct HTTPS guest origin');
  listeners.push(
    serve({
      fetch: guestListener(app).fetch,
      hostname: process.env.TUPA_HOST || '127.0.0.1',
      port: Number(process.env.TUPA_GUEST_PORT),
    }),
  );
}
for (const event of ['SIGTERM', 'SIGINT'])
  process.once(event, () => {
    let remaining = listeners.length;
    for (const listener of listeners)
      listener.close(() => {
        if (--remaining === 0) store.close();
      });
  });
