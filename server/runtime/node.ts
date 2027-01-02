import { collectUploads } from '../assets/routes';
import { vectorIndex } from './vector-index';
import { portable } from './portable';
import { startIndexer } from '../memory/jobs';
import { pdfPage } from './pdf-page';
import { localMedia } from './media';
import { guestListener } from '../sharing/guest-listener';
import { serve } from '@hono/node-server';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { random, type Platform } from '../core/platform';
import { localFiles, sqliteDatabase } from '../storage/local';
import { services, extensionAPI, type ExtensionFactory } from '../core/extensions';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createApp } from '../api/app';
import { webApps } from '../web/apps';
import { localWebFiles } from './web-files';
import { environment } from './environment';
import { watchCrashes } from './crashes';
import { machine } from './host';
import { outsideFetch } from './outside';
import { backupBeforeMigration } from './preflight';
const env = environment();
const root = resolve(env.TUPA_DATA || '.tupa-cloud');
mkdirSync(root, { recursive: true, mode: 0o700 });
const migrations = resolve('server/storage/migrations');
if (await backupBeforeMigration(root, migrations, env))
  console.log('Verified local backup before migration.');
const plugin = env.TUPA_EXTENSION;
const factory: ExtensionFactory | undefined = plugin
  ? (await import(pathToFileURL(resolve(plugin)).href)).default
  : undefined;
if (plugin && typeof factory !== 'function') throw Error('invalid_extension_factory');
const extensions = portable(factory?.(extensionAPI), env.TUPA_EMBED_MODEL, env.TUPA_VISION_MODEL);
if (env.TUPA_VECTOR_INDEX_MIB) {
  if (extensions.vectorLookup) throw Error('conflicting_vector_drivers');
  extensions.vectorLookup = vectorIndex(env.TUPA_VECTOR_INDEX_MIB);
}
const store = services(
  env,
  {
    metadata: () => sqliteDatabase(root, migrations),
    objects: () => localFiles(root),
    outside: outsideFetch(),
    media: env.TUPA_PDF_OCR === '1' ? { ...localMedia, pdfPage } : localMedia,
  },
  extensions,
);
await watchCrashes(store.db, join(root, 'crash.json'));
const path = join(root, 'bootstrap');
if (!env.TUPA_BOOTSTRAP && !existsSync(path))
  writeFileSync(path, random(), { mode: 0o600, flag: 'wx' });
const registration = env.TUPA_REGISTRATION;
const platform: Platform = {
  ...store,
  host: machine(
    root,
    env.TUPA_PLACE || undefined,
    env.TUPA_RECOVERY_STATUS,
    env.TUPA_BACKUP_CONTROL === '1',
  ),
  copyTargets: env.TUPA_COPY_TARGETS,
  pepper: env.TUPA_PEPPER,
  shareOrigin: env.TUPA_SHARE_ORIGIN,
  connectPage: env.TUPA_CONNECT_PAGE,
  origin: env.TUPA_ORIGIN || 'http://localhost:' + (env.PORT || '8787'),
  registration: registration === 'open' || registration === 'invite' ? registration : 'closed',
  bootstrap: env.TUPA_BOOTSTRAP || readFileSync(path, 'utf8').trim(),
  sandbox: env.TUPA_SANDBOX === 'true',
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
let cleaning = false;
const cleanup = setInterval(() => {
  if (!cleaning && platform.storage.multipart) {
    cleaning = true;
    void collectUploads(platform)
      .catch(() => {})
      .finally(() => {
        cleaning = false;
      });
  }
}, 15000);
// Built web apps sit beside the bundled server.
const web = webApps(localWebFiles(fileURLToPath(new URL('./web', import.meta.url))));
const server = serve(
  {
    fetch: async (request: Request, env) => (await web(request)) ?? app.fetch(request, env),
    hostname: env.TUPA_HOST || '127.0.0.1',
    port: Number(env.PORT || 8787),
  },
  (info) => console.log('Tupa listening on port ' + info.port),
);
const stopIndex = startIndexer(platform);
const listeners = [server];
if (env.TUPA_GUEST_PORT) {
  const share = new URL(env.TUPA_SHARE_ORIGIN ?? '');
  if (
    share.protocol !== 'https:' ||
    share.origin !== env.TUPA_SHARE_ORIGIN ||
    share.origin === platform.origin
  )
    throw Error('Provide a distinct HTTPS guest origin');
  listeners.push(
    serve({
      fetch: guestListener(app).fetch,
      hostname: env.TUPA_HOST || '127.0.0.1',
      port: Number(env.TUPA_GUEST_PORT),
    }),
  );
}
for (const event of ['SIGTERM', 'SIGINT'])
  process.once(event, () => {
    clearInterval(cleanup);
    let remaining = listeners.length;
    for (const listener of listeners)
      listener.close(() => {
        if (--remaining === 0) void stopIndex().finally(() => store.close());
      });
  });
