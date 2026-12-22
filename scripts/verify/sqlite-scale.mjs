// Opt-in, local only. Seed the real schema in batches while the server is
// stopped. Exercise the built server over loopback. No installation inputs.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { cpSync, mkdtempSync, readdirSync, rmSync, statfsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    rows: { type: 'string', default: '1000' },
    samples: { type: 'string', default: '3' },
  },
});
const rows = Number(values.rows);
const samples = Number(values.samples);
if (
  !Number.isSafeInteger(rows) ||
  rows < 1000 ||
  rows > 1000000 ||
  rows % 100 !== 0 ||
  !Number.isSafeInteger(samples) ||
  samples < 1 ||
  samples > 20
)
  throw Error('Use --rows 1000..1000000 in multiples of 100 and --samples 1..20.');
const root = fileURLToPath(new URL('../..', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'tupa-sqlite-scale-'));
const data = join(dir, 'data');
const dbPath = join(data, 'cloud.sqlite');
const device = '018cc251-f400-7000-a000-000000000000';
const id = (n) => '018cc251-f400-7000-8000-' + String(n).padStart(12, '0');
const bootstrap = randomBytes(32).toString('hex');
const login = { email: 'scale@example.test', password: randomBytes(32).toString('hex') };
const type = 'app.scale0.item';
const timings = {};
const disk = () => {
  const { bsize, bavail } = statfsSync(dir);
  return bsize * bavail;
};
const used = () =>
  readdirSync(data, { withFileTypes: true }).reduce(
    (sum, entry) => sum + (entry.isFile() ? statSync(join(data, entry.name)).size : 0),
    0,
  );
const reserve = 1024 ** 3;
let peak = 0;
function checkSpace(remaining) {
  if (disk() < reserve + remaining * 5300)
    throw Error('Insufficient temporary disk space for requested workload.');
}

async function host(run) {
  const child = spawn(process.execPath, [join(root, 'dist/server.mjs')], {
    cwd: dir,
    env: {
      PATH: process.env.PATH,
      TUPA_HOST: '127.0.0.1',
      PORT: '0',
      TUPA_AI: 'off',
      TUPA_DATA: data,
      TUPA_REGISTRATION: 'closed',
      TUPA_BOOTSTRAP: bootstrap,
    },
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const done = once(child, 'exit');
  let result, exit;
  try {
    const line = await Promise.race([
      once(child.stdout, 'data', { signal: AbortSignal.timeout(120000) }).then(([chunk]) =>
        String(chunk),
      ),
      done.then(() => ''),
    ]);
    const port = /^Tupa listening on port (\d+)\s*$/.exec(line)?.[1];
    if (!port) throw Error('Host did not start. Run pnpm build first.');
    const request = async (path, token, body, method = body ? 'POST' : 'GET') => {
      const response = await fetch('http://127.0.0.1:' + port + '/v1/' + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(120000),
      });
      if (!response.ok) throw Error(method + ' ' + path.split('?')[0] + ' ' + response.status);
      return response.json();
    };
    result = await run(request);
  } finally {
    child.kill('SIGTERM');
    const timeout = setTimeout(() => child.kill('SIGKILL'), 30000);
    [exit] = await done.finally(() => clearTimeout(timeout));
  }
  if (exit !== 0) throw Error('Host stopped unexpectedly.');
  return result;
}

function seed(zone) {
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(
      'PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA temp_store=MEMORY;',
    );
    // Fixed-width identifiers and unique timestamps make the expected search
    // order deterministic. Normal triggers populate FTS, the feed and indexing jobs.
    const insert = db.prepare(`WITH RECURSIVE counter(n) AS
     (VALUES(CAST(? AS INTEGER)) UNION ALL SELECT n+1 FROM counter WHERE n<?),
     source AS MATERIALIZED (SELECT n, ? AS zone, ? AS device,
       printf('018cc251-f400-7000-8000-%012d',n) AS id,
       printf('018cc251-f400-7001-8000-%012d',n) AS op,
       'app.scale'||(n%100)||'.item' AS type,
       strftime('%Y-%m-%dT%H:%M:%fZ',1704067200+n,'unixepoch') AS occurred,
       printf('%013d-000000-',1704067200000+n*1000)||? AS stamp,
       printf('journal entry%08d',n)||CASE WHEN n=1 THEN ' 旅行' ELSE '' END AS title
       FROM counter)
     INSERT INTO records(zone,id,type,doc,op,stamp,occurred,deleted,search)
       SELECT zone,id,type,json_object('id',id,'zoneId',zone,'type',type,
         'schemaVersion',1,'createdAt',occurred,'updatedAt',stamp,'updatedBy',device,
         'clocks',json_object('p:title',stamp),'deleted',json('false'),
         'payload',json_object('title',title)),op,stamp,occurred,0,title FROM source`);
    for (let n = 0; n < rows; n += 5000) {
      const end = Math.min(rows, n + 5000);
      checkSpace(rows - n);
      insert.run(n + 1, end, zone, device, device);
      peak = Math.max(peak, used());
      if (end % 100000 === 0) console.error('Seeded ' + end + ' rows.');
    }
    assert.equal(db.prepare('SELECT count(*) AS n FROM records').get().n, rows);
    assert.equal(db.prepare('SELECT max(seq) AS n FROM changes').get().n, rows);
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } finally {
    db.close();
  }
}
async function timed(name, run, validate) {
  const times = [];
  for (let i = 0; i < samples; i++) {
    const start = performance.now();
    const result = await run();
    times.push(Math.round((performance.now() - start) * 100) / 100);
    validate(result);
  }
  timings[name] = times;
}
const expectIds = (items, indices) =>
  assert.deepEqual(
    items.map((item) => item.id),
    indices.map(id),
  );
async function exercise(request) {
  const { accessToken: owner, zoneId } = await request('auth/login', undefined, login);
  const { token: app } = await request('me/apps/app.scale0/credentials', owner, { zoneId });
  const search = (q, token = owner) => request('search?limit=10&q=' + encodeURIComponent(q), token);
  const newest = (step) => Array.from({ length: 10 }, (_, i) => rows - i * step);
  await timed(
    'rarePrefix',
    () => search('entry00000001'),
    (page) => expectIds(page.items, [1]),
  );
  await timed(
    'commonPrefix',
    () => search('journal'),
    (page) => expectIds(page.items, newest(1)),
  );
  await timed(
    'unicodeSubstring',
    () => search('旅行'),
    (page) => expectIds(page.items, [1]),
  );
  await timed(
    'appPrefix',
    () => search('journal', app),
    (page) => expectIds(page.items, newest(100)),
  );
  const pull = (cursor, token = owner) => request('sync?limit=10&cursor=' + cursor, token);
  for (const [name, cursor, step, token] of [
    ['firstPage', 0, 1, owner],
    ['tailPage', rows - 10, 1, owner],
    ['appTailPage', rows - 1000, 100, app],
  ]) {
    await timed(
      name,
      () => pull(cursor, token),
      (page) => {
        assert.equal(page.hasMore, cursor + 10 * step < rows);
        assert.equal(page.cursor, cursor + 10 * step);
        expectIds(
          page.items.map((i) => i.record),
          Array.from({ length: 10 }, (_, i) => cursor + step * (i + 1)),
        );
      },
    );
  }
  const operations = [
    { id: id(rows), op: '018cc251-f400-7002-8000-000000000001', patch: { title: 'edited' } },
  ];
  const start = performance.now();
  const receipt = await request('sync', app, { operations });
  timings.edit = [Math.round((performance.now() - start) * 100) / 100];
  assert.equal(receipt.items[0].payload.title, 'edited');
  await timed(
    'replay',
    () => request('sync', app, { operations }),
    (response) => assert.deepEqual(response, receipt),
  );
  const delta = await pull(rows);
  assert.equal(delta.items.length, 1);
  assert.deepEqual(delta.items[0].record, receipt.items[0]);
  assert.equal((await search('edited', app)).items[0].id, id(rows));
  await request('records/' + id(rows), app, undefined, 'DELETE');
  const tombstones = await pull(delta.cursor, app);
  assert.equal(tombstones.items.length, 1);
  assert.equal(tombstones.items[0].record.deleted, true);
  assert.equal((await search('edited')).items.length, 0);
}
try {
  checkSpace(rows);
  cpSync(join(root, 'server/storage/migrations'), join(dir, 'server/storage/migrations'), {
    recursive: true,
  });
  const zone = await host(async (request) => {
    const { accessToken, zoneId } = await request('auth/register', undefined, {
      ...login,
      bootstrap,
    });
    await request(
      'me/apps/app.scale0',
      accessToken,
      { version: 2, appId: 'app.scale0', types: { [type]: {} } },
      'PUT',
    );
    return zoneId;
  });
  const started = performance.now();
  seed(zone);
  const seedMs = Math.round(performance.now() - started);
  const seededBytes = used();
  checkSpace(0);
  await host(exercise);
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    assert.equal(db.prepare('SELECT max(seq) AS n FROM changes').get().n, rows + 2);
    const pending = db.prepare('SELECT count(*) AS n FROM memory_jobs').get().n;
    console.log(
      JSON.stringify({
        version: 1,
        rows,
        types: 100,
        samples,
        node: process.version,
        sqlite: db.prepare('SELECT sqlite_version() AS v').get().v,
        seedMs,
        seededBytes,
        seedPeakBytes: peak,
        stoppedBytes: used(),
        pendingMemoryJobs: pending,
        timingsMs: timings,
      }),
    );
  } finally {
    db.close();
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
