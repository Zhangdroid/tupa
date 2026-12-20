import { spawn, execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer } from 'node:net';
const temp = await mkdtemp(join(tmpdir(), 'tupa-check-'));
const config = resolve('server/wrangler.json');
const wrangler = resolve('node_modules/.bin/wrangler');
const services = [];
const secret = () => randomBytes(32).toString('hex');
const key = secret(),
  localKey = secret();
const env = {
  ...process.env,
  TUPA_AI: 'off',
  TUPA_EXTENSION: '',
  WRANGLER_SEND_METRICS: 'false',
  WRANGLER_HIDE_BANNER: 'true',
  WRANGLER_REGISTRY_PATH: join(temp, 'registry'),
  WRANGLER_LOG_PATH: join(temp, 'wrangler.log'),
};
async function port() {
  const s = createServer().listen(0, '127.0.0.1');
  await once(s, 'listening');
  const result = s.address().port;
  s.close();
  await once(s, 'close');
  return result;
}
async function start(cmd, args, options, number) {
  const child = spawn(cmd, args, {
    env: { ...env, ...options },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  services.push(child);
  const url = 'http://127.0.0.1:' + number;
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw Error('Server startup failed');
    const res = await fetch(url + '/health').catch(() => null);
    if (res?.ok && (await res.json()).service === 'tupa-cloud') return url;
    await delay(250);
  }
  throw Error('Server did not become ready');
}
try {
  const vars = join(temp, 'test.env');
  await writeFile(
    vars,
    'TUPA_ORIGIN=https://worker.example\nTUPA_BOOTSTRAP=' +
      key +
      '\nTUPA_PEPPER=' +
      secret() +
      '\n',
    {
      mode: 0o600,
    },
  );
  const options = ['--config', config, '--local', '--persist-to', join(temp, 'cf')];
  execFileSync(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit', env });
  execFileSync(wrangler, ['d1', 'migrations', 'apply', 'tupa-cloud-dev', ...options], {
    stdio: ['ignore', 'ignore', 'inherit'],
    env,
  });
  const dest = await port();
  const local = await start(
    process.execPath,
    ['dist/server.mjs'],
    {
      TUPA_BOOTSTRAP: localKey,
      TUPA_DATA: join(temp, 'native'),
      TUPA_HOST: '127.0.0.1',
      PORT: String(dest),
    },
    dest,
  );
  const src = await port();
  const url = await start(
    wrangler,
    [
      'dev',
      ...options,
      '--ip',
      '127.0.0.1',
      '--port',
      String(src),
      '--inspector-port',
      String(await port()),
      '--env-file',
      vars,
    ],
    {},
    src,
  );
  const smoke = spawn(process.execPath, ['scripts/smoke.mjs'], {
    stdio: 'inherit',
    env: {
      ...env,
      TUPA_DISPOSABLE: '1',
      TUPA_URL: url,
      TUPA_BOOTSTRAP: key,
      TUPA_RESTORE_URL: local,
      TUPA_RESTORE_BOOTSTRAP: localKey,
    },
  });
  const [code] = await once(smoke, 'exit');
  if (code !== 0) throw Error('Adapter roundtrip failed');
} finally {
  for (const child of services)
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await Promise.race([once(child, 'exit'), delay(2000)]);
    }
  await rm(temp, { recursive: true, force: true });
}
