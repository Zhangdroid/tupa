// Puts the relay for the ChatGPT plugin on mcp.tupa.one/my:
//
//   pnpm --filter @tupa/relay build && node scripts/deploy/relay.mjs deploy
//
// `start` runs it on this computer, for a server on localhost. See services/relay/README.md.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { note } from '../release/note.mjs';

const [action] = process.argv.slice(2);
if (!['start', 'deploy'].includes(action))
  throw Error('Usage: node scripts/deploy/relay.mjs start|deploy, see the top of the file.');
const isLocal = action === 'start';
const name = 'tupa-relay';
const host = 'mcp.tupa.one';
const port = 8788;
const wrangler = resolve('node_modules/.bin/wrangler');

/** A key that nobody has ever seen, made once. Another one would end every connection. */
function needsKey() {
  try {
    const list = execFileSync(wrangler, ['secret', 'list', '--name', name, '--format', 'json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return !JSON.parse(list).some((secret) => secret.name === 'RELAY_KEY');
  } catch (error) {
    // There is no such Worker yet. Any other failure must not replace a key that is in use.
    // Wrangler says so in words or with the code of Cloudflare.
    const answer = `${error.stdout}${error.stderr}`;
    if (/\b10007\b/.test(answer) || answer.includes(`Worker "${name}" not found`)) return true;
    throw error;
  }
}

const { compatibility_date } = JSON.parse(readFileSync('server/wrangler.json', 'utf8'));
const file = 'relay.wrangler.generated.json';
writeFileSync(
  `server/${file}`,
  JSON.stringify({
    name,
    main: '../services/relay/src/worker.ts',
    compatibility_date,
    // A server in our own zone is reached through its front door like every other one.
    compatibility_flags: ['global_fetch_strictly_public'],
    workers_dev: false,
    preview_urls: false,
    // The privacy policy says that nothing about a request is kept.
    observability: { enabled: false },
    vars: {
      RELAY_ORIGIN: isLocal ? `http://localhost:${port}` : `https://${host}`,
      ...(isLocal && { RELAY_LOCAL: 'true', RELAY_KEY: '0'.repeat(64) }),
    },
    assets: {
      directory: '../services/relay/dist',
      binding: 'WEB',
      html_handling: 'none',
      not_found_handling: 'none',
      // The page needs its headers. Its files don't, and cost nothing that way.
      run_worker_first: ['/*', '!/my/assets/*'],
    },
    ratelimits: [{ name: 'LIMIT', namespace_id: '7302', simple: { limit: 20, period: 60 } }],
    // The Trip connector has the host itself. A route goes before it, and only for these paths.
    ...(!isLocal && {
      routes: [
        '/my/*',
        '/.well-known/oauth-protected-resource/my/*',
        '/.well-known/oauth-authorization-server/my*',
      ].map((path) => ({ pattern: host + path, zone_name: 'tupa.one' })),
    }),
  }),
);

if (isLocal)
  execFileSync(wrangler, ['dev', '--config', file, '--port', String(port)], {
    cwd: 'server',
    stdio: 'inherit',
  });
else {
  const folder = mkdtempSync(join(tmpdir(), 'tupa-relay-'));
  try {
    const secrets = join(folder, 'secrets.json');
    const args = ['deploy', '--config', file, ...note()];
    if (needsKey()) {
      const RELAY_KEY = randomBytes(32).toString('hex');
      writeFileSync(secrets, JSON.stringify({ RELAY_KEY }), { mode: 0o600 });
      args.push('--secrets-file', secrets);
    }
    execFileSync(wrangler, args, { cwd: 'server', stdio: 'inherit' });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
