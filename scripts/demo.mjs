// The public demo: every web app on examples. Its server runs in the browser of the visitor. See docs/operate/demo.md.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { note } from './release/note.mjs';
import { addWebApps } from './web-assets.mjs';

const [action] = process.argv.slice(2);
const { TUPA_ORIGIN: origin } = process.env;
if (action !== 'start' && !(action === 'deploy' && origin))
  throw Error(
    'Usage: node scripts/demo.mjs start, or TUPA_ORIGIN=https://demo.example.com node scripts/demo.mjs deploy',
  );

const { compatibility_date } = JSON.parse(readFileSync('server/wrangler.json', 'utf8'));
const config = {
  name: 'tupa-demo',
  main: 'runtime/demo.ts',
  compatibility_date,
  workers_dev: false,
  preview_urls: false,
  observability: { enabled: false },
};
if (action === 'deploy') {
  const { protocol, hostname, origin: canonical } = new URL(origin);
  if (protocol !== 'https:' || canonical !== origin) throw Error('Use a canonical HTTPS origin');
  // The zone must already be in the same Cloudflare account.
  config.routes = [{ pattern: hostname, custom_domain: true }];
}
execFileSync(process.execPath, ['scripts/build-web.mjs', '--demo'], { stdio: 'inherit' });
addWebApps(config, '.', 'dist/demo');
// Files go out without the Worker: each one would count as a request, and all sites of an account
// share what its plan allows in a day. The Worker answers what is no file, such as the page of a trip.
Object.assign(config.assets, { run_worker_first: false, html_handling: 'auto-trailing-slash' });
// What `respond` in server/web/apps.ts says about every file.
const lasts = '  Cache-Control: public, max-age=31536000, immutable';
writeFileSync(
  'dist/demo/_headers',
  [
    '/*',
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: no-referrer',
    "  Content-Security-Policy: frame-ancestors 'none'",
    ...['/assets/*', '/:app/assets/*'].flatMap((files) => [files, lasts]),
    '',
  ].join('\n'),
);
// Its own name, so that the settings of a real server stay as they are.
const file = 'demo.wrangler.generated.json';
writeFileSync(`server/${file}`, JSON.stringify(config));
execFileSync(
  resolve('node_modules/.bin/wrangler'),
  [action === 'start' ? 'dev' : 'deploy', '--config', file, ...(action === 'deploy' ? note() : [])],
  { cwd: 'server', stdio: 'inherit' },
);
