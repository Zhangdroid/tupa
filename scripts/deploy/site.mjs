// Puts the built website on tupa.one: pnpm --filter @tupa/site build && node scripts/deploy/site.mjs deploy
// `start` runs the same Worker on this computer. See services/site/README.md.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { headersFile, NOTHING_LEAVES, WORKER_FIRST } from '../../services/site/src/headers.ts';
import { note } from '../release/note.mjs';

const [action] = process.argv.slice(2);
if (!['start', 'deploy'].includes(action))
  throw Error('Usage: node scripts/deploy/site.mjs start|deploy, see the top of the file.');
const pages = 'services/site/dist';
if (!existsSync(`${pages}/404.html`)) throw Error('Build it: pnpm --filter @tupa/site build');
if (readFileSync(`${pages}/404.html`, 'utf8').includes('"./'))
  throw Error('This is the build for a preview. Build again without a mode.');

const { compatibility_date } = JSON.parse(readFileSync('server/wrangler.json', 'utf8'));
writeFileSync(`${pages}/_headers`, headersFile());
const links = readFileSync(`${pages}/i.html`, 'utf8');
if (!links.includes('<head>')) throw Error('i.html has no head.');
if (!links.includes(NOTHING_LEAVES))
  writeFileSync(
    `${pages}/i.html`,
    links.replace('<head>', () => `<head>${NOTHING_LEAVES}`),
  );
const file = 'site.wrangler.generated.json';
writeFileSync(
  `server/${file}`,
  JSON.stringify({
    name: 'tupa-site',
    main: '../services/site/src/worker.ts',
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
      { binding: 'DEMO', service: 'tupa-demo' },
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
