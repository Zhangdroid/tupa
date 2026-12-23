import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** A server beside the first one, with its own Worker, database, files and secrets, all of one name. */
export function ownServer(name, short) {
  const secrets = resolve(`server/.wrangler/${short}-secrets.json`);
  const wrangler = (args) =>
    execFileSync(resolve('node_modules/.bin/wrangler'), args, {
      cwd: 'server',
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    });
  return {
    secrets,
    /** Creates what is missing, then deploys. */
    deploy: () => {
      if (!existsSync(secrets)) {
        mkdirSync(resolve('server/.wrangler'), { recursive: true });
        const key = () => randomBytes(32).toString('hex');
        writeFileSync(secrets, JSON.stringify({ TUPA_PEPPER: key(), TUPA_BOOTSTRAP: key() }), {
          mode: 0o600,
          flag: 'wx',
        });
      }
      const databases = JSON.parse(wrangler(['d1', 'list', '--json']));
      if (!databases.some((row) => row.name === name)) wrangler(['d1', 'create', name]);
      const buckets = wrangler(['r2', 'bucket', 'list']);
      if (!new RegExp(`^name:\\s*${name}$`, 'm').test(buckets))
        wrangler(['r2', 'bucket', 'create', name]);
      execFileSync(process.execPath, ['scripts/deploy.mjs', '--dev-secrets'], {
        env: { ...process.env, TUPA_CLOUD_NAME: name, TUPA_BUCKET: name },
        stdio: ['ignore', 'inherit', 'inherit'],
      });
    },
  };
}
