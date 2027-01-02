import { spawn, execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer as httpServer } from 'node:http';
import { createServer } from 'node:net';
const temp = await mkdtemp(join(tmpdir(), 'tupa-check-'));
const config = resolve('server/wrangler.json');
const wrangler = resolve('node_modules/.bin/wrangler');
const services = [];
const secret = () => randomBytes(32).toString('hex');
const pepper = secret();
const key = secret(),
  localKey = secret();
const env = {
  ...process.env,
  TUPA_AI: 'off',
  TUPA_OBJECTS: 'default',
  TUPA_PDF_OCR: '',
  TUPA_MEMORY_MODELS: '',
  TUPA_MEMORY_REMOTE: '',
  TUPA_MEMORY_POLICY: '',
  TUPA_MEMORY_REGIONS: '',
  TUPA_MEMORY_TERMS: '',
  TUPA_VECTOR_INDEX_MIB: '',
  TUPA_EMBED_MODEL: '',
  TUPA_VISION_MODEL: '',
  TUPA_EXTENSION: '',
  TUPA_BACKUP_DIR: '',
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
const bucket = new Map();
const methods = new Set();
const uploads = new Map();
const fixture = httpServer(async (req, res) => {
  if (
    !req.url.startsWith('/tupa-fixture/') ||
    !req.headers.authorization?.startsWith('AWS4-HMAC-SHA256 Credential=fixture/')
  ) {
    res.writeHead(403).end();
    return;
  }
  methods.add(req.method);
  const { pathname, searchParams } = new URL(req.url, 'http://fixture');
  const id = searchParams.get('uploadId');
  if (req.method === 'POST' && searchParams.has('uploads')) {
    const upload = secret();
    uploads.set(upload, { pathname, parts: new Map() });
    res.end(
      '<InitiateMultipartUploadResult><UploadId>' +
        upload +
        '</UploadId></InitiateMultipartUploadResult>',
    );
    return;
  }
  const session = uploads.get(id);
  if (id !== null && session?.pathname !== pathname) return res.writeHead(404).end();
  if (req.method === 'PUT') {
    const data = [];
    for await (const part of req) data.push(part);
    const bytes = Buffer.concat(data);
    if (session) {
      const number = Number(searchParams.get('partNumber'));
      if (!Number.isSafeInteger(number) || number < 1) return res.writeHead(400).end();
      const tag = '"' + secret() + '"';
      session.parts.set(number, { bytes, tag });
      res.setHeader('ETag', tag);
    } else bucket.set(pathname, bytes);
    res.end();
  } else if (req.method === 'POST' && session) {
    let xml = '';
    req.setEncoding('utf8');
    for await (const chunk of req) xml += chunk;
    const parts = [
      ...xml.matchAll(/<Part><PartNumber>([0-9]+)<\/PartNumber><ETag>([^<]+)<\/ETag><\/Part>/g),
    ];
    if (
      !parts.length ||
      parts.length !== session.parts.size ||
      parts.some(
        ([, number, tag], i) => Number(number) !== i + 1 || session.parts.get(i + 1)?.tag !== tag,
      )
    )
      return res.writeHead(400).end();
    bucket.set(pathname, Buffer.concat(parts.map((_, i) => session.parts.get(i + 1).bytes)));
    uploads.delete(id);
    res.end('<CompleteMultipartUploadResult></CompleteMultipartUploadResult>');
  } else if (req.method === 'DELETE') {
    if (session) uploads.delete(id);
    else bucket.delete(pathname);
    res.writeHead(204).end();
  } else if (req.method === 'GET' && bucket.has(pathname)) {
    const bytes = bucket.get(pathname);
    if (!req.headers.range) return res.end(bytes);
    const range = /^bytes=([0-9]+)-([0-9]+)$/.exec(req.headers.range);
    const start = Number(range?.[1]),
      end = Number(range?.[2]);
    if (!range || start > end || end >= bytes.length) return res.writeHead(416).end();
    res.writeHead(206, { 'Content-Range': 'bytes ' + start + '-' + end + '/' + bytes.length });
    res.end(bytes.subarray(start, end + 1));
  } else res.writeHead(404).end();
});
try {
  let storage = '';
  if (process.argv.includes('--s3')) {
    fixture.listen(0, '127.0.0.1');
    await once(fixture, 'listening');
    storage = [
      'TUPA_OBJECTS=s3',
      'TUPA_S3_REGION=us-west-2',
      'TUPA_S3_BUCKET=tupa-fixture',
      'TUPA_S3_ACCESS_KEY_ID=fixture',
      'TUPA_S3_SECRET_ACCESS_KEY=' + secret(),
      'TUPA_S3_ENDPOINT=http://127.0.0.1:' + fixture.address().port,
      '',
    ].join('\n');
  }
  const vars = join(temp, 'test.env');
  await writeFile(
    vars,
    'TUPA_ORIGIN=https://worker.example\nTUPA_CONNECT_PAGE=https://connect.example/approve\nTUPA_BOOTSTRAP=' +
      key +
      '\nTUPA_PEPPER=' +
      pepper +
      '\n' +
      storage,
    {
      mode: 0o600,
    },
  );
  const options = ['--config', config, '--local', '--persist-to', join(temp, 'cf')];
  // Checks that run side by side share one finished build.
  if (!process.env.TUPA_BUILT)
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
      TUPA_CONNECT_PAGE: 'https://connect.example/approve',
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
  if (process.argv.includes('--recovery')) {
    const { exerciseD1 } = await import('./recovery-d1-smoke.mjs');
    const worker = services.at(-1);
    await exerciseD1({
      url,
      key,
      config,
      temp,
      pepper,
      port,
      start,
      stop: async () => {
        const exited = once(worker, 'exit');
        worker.kill('SIGTERM');
        await exited;
      },
    });
  } else if (process.argv.includes('--conformance') || process.argv.includes('--sync-soak')) {
    const soak = process.argv.includes('--sync-soak');
    if (soak && (storage || process.argv.includes('--conformance')))
      throw Error('Run the sync soak separately');
    const client = soak
      ? ['conformance/v1/sync_scenario.py', '--rounds', '512', '--seed', '1729']
      : ['conformance/v1/run.py'];
    const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    for (const [name, origin, bootstrap] of [
      ['Node', local, localKey],
      ['Workers', url, key],
    ]) {
      console.log('Running v1 conformance on ' + name);
      // Let the local S3 fixture serve signed requests while the Python client runs.
      const runner = spawn(python, ['-I', '-B', ...client], {
        stdio: ['ignore', 'pipe', 'inherit'],
        env: {
          ...env,
          TUPA_DISPOSABLE: '1',
          TUPA_TEST_URL: origin,
          TUPA_TEST_BOOTSTRAP: bootstrap,
        },
      });
      const output = [];
      runner.stdout.on('data', (chunk) => output.push(chunk));
      const [status] = await once(runner, 'close');
      if (status !== 0) throw Error(name + ' conformance failed');
      if (soak) {
        const report = JSON.parse(Buffer.concat(output).toString());
        if (
          report.ok !== true ||
          report.events !== 4104 ||
          report.partialFailures !== 128 ||
          report.traceSha256 !== 'e54737a8ef9cf3881ac2bfe63d9f9ed51ee2039b36a709eb6e3e8117b38f5720'
        )
          throw Error(name + ' sync trace mismatch');
        console.log(name + ' verified 4104 sync operations and 128 partial failures.');
        continue;
      }
      await writeFile(join(temp, name + '.json'), Buffer.concat(output));
      console.log(name + ' v1 conformance passed.');
    }
    if (!soak) {
      execFileSync(
        python,
        [
          '-I',
          '-B',
          'conformance/v1/compare.py',
          join(temp, 'Node.json'),
          join(temp, 'Workers.json'),
        ],
        { stdio: 'inherit' },
      );
      const bundle = process.env.TUPA_CONTRACT_BUNDLE;
      execFileSync(
        python,
        [
          '-I',
          '-B',
          'scripts/verify/freeze-contract.py',
          join(temp, 'Node.json'),
          bundle ? resolve(bundle) : join(temp, 'v1.zip'),
        ],
        { stdio: 'inherit', env },
      );
    }
  } else {
    const smoke = spawn(process.execPath, ['scripts/verify/smoke.mjs'], {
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
  }
  if (storage) {
    if (!methods.has('PUT') || !methods.has('GET') || !methods.has('DELETE'))
      throw Error('S3 fixture was not fully exercised');
    console.log('Worker, D1 and signed S3 fixture passed.');
  }
} finally {
  if (fixture.listening) fixture.close();
  for (const child of services)
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await Promise.race([once(child, 'exit'), delay(2000)]);
    }
  await rm(temp, { recursive: true, force: true });
}
