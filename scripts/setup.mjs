import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

import { environment } from '../server/runtime/environment.ts';
const env = environment();
const dev = process.argv.includes('--dev');
const worker = process.argv.includes('--worker');
const nas = process.argv.includes('--nas');
if ([dev, worker, nas].filter(Boolean).length > 1) throw Error('Select one setup target.');
const config =
  dev || worker ? JSON.parse(await readFile('server/wrangler.generated.json', 'utf8')) : null;
if (
  dev &&
  (config.name !== 'tupa-cloud-dev' ||
    !/^https:\/\/tupa-cloud-dev\.[a-z0-9-]+\.workers\.dev$/.test(config.vars?.TUPA_ORIGIN))
)
  throw Error('Deploy with TUPA_ORIGIN set to your development Worker origin first.');
if (
  worker &&
  (await readFile('server/.wrangler/verified-origin', 'utf8')) !== config.vars?.TUPA_ORIGIN
)
  throw Error('The deployed origin could not be verified.');
const origin =
  dev || worker
    ? config.vars.TUPA_ORIGIN
    : nas
      ? 'http://localhost:8787'
      : env.TUPA_ORIGIN || 'http://localhost:' + (env.PORT || '8787');
const url = new URL(origin);
if (
  url.origin !== origin ||
  !(url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost'))
)
  throw Error('Use a trusted HTTPS origin or http://localhost:8787.');
function nasKey() {
  const result = spawnSync('docker', ['compose', 'exec', '-T', 'cloud', 'cat', '/data/bootstrap'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (result.status !== 0) throw Error('Could not read setup key from the local Compose service.');
  return result.stdout.trim();
}
const bootstrap = nas
  ? nasKey()
  : worker
    ? JSON.parse(await readFile('server/.wrangler/install-secrets.json', 'utf8')).TUPA_BOOTSTRAP
    : dev
      ? JSON.parse(await readFile('server/.wrangler/dev-secrets.json', 'utf8')).TUPA_BOOTSTRAP
      : (env.TUPA_BOOTSTRAP ??
        (await readFile(join(env.TUPA_DATA || '.tupa-cloud', 'bootstrap'), 'utf8')).trim());
if (!bootstrap) throw Error('Missing setup key');
const res = await fetch(origin + '/v1/auth/setup', {
  method: 'POST',
  redirect: 'error',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ bootstrap }),
  signal: AbortSignal.timeout(15000),
});
if (res.status === 409) {
  console.log('Already initialized. Sign in at ' + origin);
  process.exit(0);
}
if (!res.ok) throw Error('Setup unavailable for ' + origin + ' (HTTP ' + res.status + ').');
const { ticket } = await res.json();
if (!/^[a-f0-9]{64}$/.test(ticket)) throw Error('Invalid setup ticket');
const link = origin + '/#setup_' + ticket;
if (process.platform === 'darwin' && !process.argv.includes('--copy')) {
  const result = spawnSync('/usr/bin/open', [link], { stdio: 'ignore' });
  if (result.status !== 0) throw Error('Could not open setup. Retry with --copy.');
  console.log('Opened the ten-minute setup link for ' + origin);
} else {
  const clipboard =
    process.platform === 'darwin'
      ? 'pbcopy'
      : process.platform === 'win32'
        ? 'clip'
        : process.env.WAYLAND_DISPLAY
          ? 'wl-copy'
          : 'xclip';
  const copied = spawnSync(clipboard, clipboard === 'xclip' ? ['-selection', 'clipboard'] : [], {
    input: link,
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  if (copied.status !== 0)
    throw Error('No clipboard available. Use the setup key in the owner page.');
  console.log('Copied the ten-minute setup link. Paste it into a private browser window.');
}
