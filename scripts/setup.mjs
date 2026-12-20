import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const dev = process.argv.includes('--dev');
const config = dev ? JSON.parse(await readFile('server/wrangler.generated.json', 'utf8')) : null;
if (
  dev &&
  (config.name !== 'tupa-cloud-dev' ||
    !/^https:\/\/tupa-cloud-dev\.[a-z0-9-]+\.workers\.dev$/.test(config.vars?.TUPA_ORIGIN))
)
  throw Error('Deploy with TUPA_ORIGIN set to your development Worker origin first.');
const origin = dev ? config.vars.TUPA_ORIGIN : process.env.TUPA_ORIGIN || 'http://localhost:8787';
const url = new URL(origin);
if (
  url.origin !== origin ||
  !(url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost'))
)
  throw Error('Use a trusted HTTPS origin or http://localhost:8787.');
const bootstrap = dev
  ? JSON.parse(await readFile('server/.wrangler/dev-secrets.json', 'utf8')).TUPA_BOOTSTRAP
  : (process.env.TUPA_BOOTSTRAP ??
    (await readFile(join(process.env.TUPA_DATA || '.tupa-cloud', 'bootstrap'), 'utf8')).trim());
if (!bootstrap) throw Error('Missing setup key');
const res = await fetch(origin + '/v1/auth/setup', {
  method: 'POST',
  redirect: 'error',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ bootstrap }),
  signal: AbortSignal.timeout(15000),
});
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
