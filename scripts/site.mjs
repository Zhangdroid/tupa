// Puts the built website on tupa.one: pnpm --filter @tupa/site build && node scripts/site.mjs deploy
// `start` runs the same Worker on this computer. See apps/site/README.md.
import { execFileSync } from 'node:child_process';
import { existsSync, globSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { headersFile, NOTHING_CONNECTS, WORKER_FIRST } from '../apps/site/src/headers.ts';
import { note } from './release/note.mjs';

const [action] = process.argv.slice(2);
if (!['start', 'deploy'].includes(action))
  throw Error('Usage: node scripts/site.mjs start|deploy, see the top of the file.');
const pages = 'apps/site/dist';
if (!existsSync(`${pages}/404.html`)) throw Error('Build it: pnpm --filter @tupa/site build');
if (readFileSync(`${pages}/404.html`, 'utf8').includes('"./'))
  throw Error('This is the build for a preview. Build again without a mode.');

const { compatibility_date } = JSON.parse(readFileSync('server/wrangler.json', 'utf8'));
writeFileSync(`${pages}/_headers`, headersFile());
for (const name of globSync('**/*.html', { cwd: pages }).filter((one) => one !== 'index.html')) {
  const page = readFileSync(`${pages}/${name}`, 'utf8');
  if (page.includes(NOTHING_CONNECTS)) continue;
  if (!page.includes('<head>')) throw Error(`${name} has no head.`);
  writeFileSync(
    `${pages}/${name}`,
    page.replace('<head>', () => `<head>${NOTHING_CONNECTS}`),
  );
}
const file = 'site.wrangler.generated.json';
writeFileSync(
  `server/${file}`,
  JSON.stringify({
    name: 'tupa-site',
    main: '../apps/site/src/worker.ts',
    compatibility_date,
    workers_dev: false,
    preview_urls: false,
    // The privacy policy says that the website keeps no logs.
    observability: { enabled: false },
    assets: {
      directory: `../${pages}`,
      binding: 'ASSETS',
      run_worker_first: WORKER_FIRST,
      html_handling: 'auto-trailing-slash',
      // The Worker answers with the page for that.
      not_found_handling: 'none',
    },
    services: [
      { binding: 'EARLIER', service: 'tupa-web' },
      // Holds where each app can be used, see scripts/ops/app-status.mjs.
      { binding: 'STATUS', service: 'tupa-dev' },
    ],
    ...(action === 'deploy' && {
      routes: ['tupa.one', 'www.tupa.one'].map((pattern) => ({ pattern, custom_domain: true })),
    }),
  }),
);
execFileSync(
  resolve('node_modules/.bin/wrangler'),
  [action === 'start' ? 'dev' : 'deploy', '--config', file, ...(action === 'deploy' ? note() : [])],
  { cwd: 'server', stdio: 'inherit' },
);
