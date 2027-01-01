// Puts the Worker that counts presses, and the page with the sums, on counts.tupa.one:
//
//   pnpm --filter @tupa/counts build && node scripts/deploy/counts.mjs deploy
//
// `start` runs it on this computer. See services/counts/README.md.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { note } from '../release/note.mjs';

const [action] = process.argv.slice(2);
if (!['start', 'deploy'].includes(action))
  throw Error('Usage: node scripts/deploy/counts.mjs start|deploy, see the top of the file.');

const { compatibility_date } = JSON.parse(readFileSync('server/wrangler.json', 'utf8'));
const file = 'counts.wrangler.generated.json';
writeFileSync(
  `server/${file}`,
  JSON.stringify({
    name: 'tupa-counts',
    main: '../services/counts/src/worker.ts',
    compatibility_date,
    workers_dev: false,
    preview_urls: false,
    // The privacy policy says that nothing about a visitor is kept.
    observability: { enabled: false },
    // The page. Everything else is a question to the Worker.
    assets: { directory: '../services/counts/dist' },
    durable_objects: { bindings: [{ name: 'COUNTS', class_name: 'CountsObject' }] },
    migrations: [{ tag: 'v1', new_sqlite_classes: ['CountsObject'] }],
    // A visit sends once, or again when someone comes back to the tab, so nobody needs more.
    ratelimits: [{ name: 'LIMIT', namespace_id: '7301', simple: { limit: 30, period: 60 } }],
    ...(action === 'deploy' && {
      routes: [{ pattern: 'counts.tupa.one', custom_domain: true }],
    }),
  }),
);
execFileSync(
  resolve('node_modules/.bin/wrangler'),
  [action === 'start' ? 'dev' : 'deploy', '--config', file, ...(action === 'deploy' ? note() : [])],
  { cwd: 'server', stdio: 'inherit' },
);
