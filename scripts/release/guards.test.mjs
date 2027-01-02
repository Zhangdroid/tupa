import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canDeployReview,
  clear,
  checkMigrations,
  protectMy,
  queryTag,
  queryCommit,
} from './guards.mjs';
import { selected, requestFrom } from './request.mjs';

const now = Date.now();
const request = '1234-1';
const run = {
  head_sha: queryCommit,
  head_branch: queryTag,
  display_title: 'Review check ' + request,
  path: '.github/workflows/review-query.yml',
  event: 'workflow_dispatch',
  conclusion: 'success',
  created_at: new Date(now - 20000).toISOString(),
};
const job = {
  head_sha: queryCommit,
  name: 'Read Apple review state',
  conclusion: 'success',
  steps: [
    {
      name: 'Review server available',
      completed_at: new Date(now - 5000).toISOString(),
      conclusion: 'success',
    },
  ],
};

void test('only a fresh positive decision from the pinned reader applies to this run', async () => {
  assert.ok(clear(run, job, request, now));
  assert.ok(!clear(run, job, request, now + 900000));
  assert.ok(!clear(run, job, 'different', now));
  for (const field of ['head_sha', 'head_branch', 'event', 'path', 'conclusion'])
    assert.ok(!clear({ ...run, [field]: 'other' }, job, request, now));
  assert.ok(
    !clear(run, { ...job, steps: [{ ...job.steps[0], conclusion: 'skipped' }] }, request, now),
  );
  for (const status of ['in_progress', 'completed']) {
    const ask = async (path) =>
      path.endsWith('/jobs')
        ? { jobs: [job] }
        : path.includes('iphone.yml')
          ? { workflow_runs: [{ status, updated_at: new Date(now).toISOString() }] }
          : run;
    assert.equal(await canDeployReview({ id: 1, request }, ask), false);
  }
});
void test('approval for one deployment never releases an unchecked target', () => {
  const data = {
    source: 'a'.repeat(40),
    date: '2026-12-31',
    request,
    demo: 'success',
    server: 'failure',
    id: 3,
  };
  const message = 'deploy: ' + JSON.stringify(data);
  assert.throws(() => requestFrom(message, 'tree', 'other'));
  assert.throws(() => requestFrom('other', 'tree', 'tree'));
  assert.deepEqual([...selected(requestFrom(message, 'tree', 'tree'))], ['demo']);
  assert.deepEqual([...selected({ server: 'success' })], ['sandbox', 'my']);
  assert.deepEqual([...selected({ server: 'success', id: 1 })], ['sandbox', 'my', 'review']);
  assert.equal(selected({}).size, 0);
});

void test('My needs a matching D1 ledger, additive SQL and a recoverable bookmark', () => {
  const applied = ['001.sql'];
  const files = { '001.sql': '', '002.sql': 'CREATE TABLE new_data(id TEXT);' };
  checkMigrations(applied, files);
  assert.throws(() => checkMigrations([], files));
  assert.throws(() => checkMigrations(['missing.sql'], files));
  for (const sql of [
    'DELETE FROM users',
    'DROP TABLE users',
    'CREATE TABLE a(x); DROP TABLE users;',
  ])
    assert.throws(() => checkMigrations(applied, { ...files, '002.sql': sql }));
  const calls = [];
  assert.throws(
    () =>
      protectMy((...args) => {
        calls.push(args);
        return args[1] === 'execute'
          ? [
              {
                results: readdirSync('server/storage/migrations')
                  .filter((name) => name.endsWith('.sql'))
                  .sort()
                  .map((name) => ({ name })),
              },
            ]
          : {};
      }),
    /recovery point/,
  );
  assert.equal(calls[1][1], 'time-travel');
  assert.equal(calls[0][2], 'tupa-cloud-dev');
});

void test('the reviewed change mark trigger preserves existing rows and only marks new changes', () => {
  const dir = 'server/storage/migrations/';
  const name = '0044_change_marks.sql';
  const applied = readdirSync(dir)
    .filter((file) => file.endsWith('.sql') && file < name)
    .sort();
  const files = Object.fromEntries(
    [...applied, name].map((file) => [file, readFileSync(dir + file, 'utf8')]),
  );
  checkMigrations(applied, files);
  assert.throws(
    () => checkMigrations(applied, { ...files, [name]: 'CREATE TABLE other(x);' }),
    /Reviewed migration changed/,
  );
  assert.throws(
    () => checkMigrations(applied, { ...files, '0045_other.sql': files[name] }),
    /Review this migration/,
  );
  const db = new DatabaseSync(':memory:');
  try {
    for (const file of applied) db.exec(files[file]);
    db.exec(`
      INSERT INTO users(id,email,pass,name,quota,created) VALUES('u','u@example.org','fixture','U',0,1);
      INSERT INTO spaces(id,owner) VALUES('s','u');
      INSERT INTO zones(id,space,name) VALUES('z','s','sample');
      INSERT INTO changes(zone,id,doc,op) VALUES('z','old','{}','one');
    `);
    const history = db.prepare('SELECT * FROM changes ORDER BY seq');
    const before = history.all();
    db.exec(files[name]);
    assert.deepEqual(history.all(), before);
    const marks = db.prepare('SELECT seq,mark FROM change_marks ORDER BY seq');
    assert.equal(marks.all().length, 0);
    db.exec(
      "INSERT INTO changes(zone,id,doc,op) VALUES('z','new','{}','two'),('z','next','{}','three')",
    );
    const rows = marks.all();
    assert.deepEqual(
      rows.map((r) => r.seq),
      history
        .all()
        .slice(1)
        .map((r) => r.seq),
    );
    for (const row of rows) assert.match(row.mark, /^[a-f0-9]{32}$/);
    assert.notEqual(rows[0].mark, rows[1].mark);
    db.exec("DELETE FROM changes WHERE id='new'");
    assert.deepEqual(marks.all(), [rows[1]]);
    assert.deepEqual(history.all()[0], before[0]);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    db.close();
  }
});

void test('background accounting leaves old jobs intact and checkpoints follow only their job', () => {
  const dir = 'server/storage/migrations/';
  const name = '0046_background_steps.sql';
  const applied = readdirSync(dir)
    .filter((file) => file.endsWith('.sql') && file < '0045')
    .sort();
  const files = Object.fromEntries(
    [...applied, '0045_background_usage.sql', name].map((file) => [
      file,
      readFileSync(dir + file, 'utf8'),
    ]),
  );
  checkMigrations(applied, files);
  assert.throws(
    () => checkMigrations(applied, { ...files, [name]: files[name] + 'DELETE FROM memory_jobs;' }),
    /Reviewed migration changed/,
  );
  const db = new DatabaseSync(':memory:');
  try {
    for (const file of applied) db.exec(files[file]);
    db.exec(`
      INSERT INTO users(id,email,pass,name,quota,created) VALUES('u','u@example.org','fixture','U',0,1);
      INSERT INTO spaces(id,owner) VALUES('s','u');
      INSERT INTO zones(id,space,name) VALUES('z','s','sample');
      INSERT INTO records(zone,id,type,doc,op,stamp,occurred,deleted,search)
        VALUES ('z','first','tupa.note','{}','a','1','1',0,''), ('z','second','tupa.note','{}','b','1','1',0,'');
      UPDATE memory_jobs SET lease='running',attempts=2,due=100 WHERE id='second';
    `);
    const jobs = db.prepare('SELECT * FROM memory_jobs ORDER BY id');
    const before = jobs.all();
    db.exec(files['0045_background_usage.sql']);
    db.exec(files[name]);
    assert.deepEqual(jobs.all(), before);
    db.exec(`
      INSERT INTO background_steps VALUES ('z','first','x','{}'),('z','second','x','{}');
      DELETE FROM memory_jobs WHERE id='first';
    `);
    assert.deepEqual(jobs.all(), before.slice(1));
    assert.deepEqual(
      db
        .prepare('SELECT id FROM background_steps')
        .all()
        .map((row) => row.id),
      ['second'],
    );
    assert.equal(db.prepare('SELECT count(*) AS n FROM records').get().n, 2);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    db.close();
  }
});

void test('media and copy migrations preserve existing originals and only track new uploads', () => {
  const dir = 'server/storage/migrations/';
  const applied = readdirSync(dir)
    .filter((name) => name.endsWith('.sql') && name < '0047')
    .sort();
  const additions = ['0047_media.sql', '0048_copies.sql'];
  const files = Object.fromEntries(
    [...applied, ...additions].map((name) => [name, readFileSync(dir + name, 'utf8')]),
  );
  checkMigrations(applied, files);
  for (const name of additions) {
    assert.throws(
      () => checkMigrations(applied, { ...files, [name]: files[name] + 'DELETE FROM blobs;' }),
      /Reviewed migration changed/,
    );
  }
  const db = new DatabaseSync(':memory:');
  try {
    for (const file of applied) db.exec(files[file]);
    db.exec(`
      INSERT INTO users(id,email,pass,name,quota,created) VALUES('u','u@example.org','fixture','U',0,1);
      INSERT INTO spaces(id,owner) VALUES('s','u');
      INSERT INTO zones(id,space,name) VALUES('z','s','sample');
      INSERT INTO blobs(zone,hash,size,created) VALUES('z','old',33554433,1);
      INSERT INTO asset_objects VALUES('key','z',0,0);
      INSERT INTO asset_uploads VALUES('upload','z','new',33554433,1);
      INSERT INTO asset_parts VALUES('upload',1,'block','key');
    `);
    const originals = db.prepare('SELECT * FROM blobs ORDER BY created');
    const before = originals.all();
    for (const file of additions) db.exec(files[file]);
    assert.deepEqual(originals.all(), before);
    for (const table of [
      'asset_blocks',
      'asset_assemblies',
      'copy_plans',
      'copy_runs',
      'copy_receipts',
    ])
      assert.equal(db.prepare('SELECT count(*) n FROM ' + table).get().n, 0);
    db.exec("INSERT INTO blobs(zone,hash,size,created) VALUES('z','new',33554433,2)");
    assert.equal(
      db.prepare("SELECT digest FROM asset_blocks WHERE zone='z' AND hash='new' AND part=1").get()
        .digest,
      'block',
    );
    db.exec("DELETE FROM blobs WHERE hash='new'");
    assert.equal(db.prepare('SELECT count(*) n FROM asset_blocks').get().n, 0);
    assert.deepEqual(originals.all(), before);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    db.close();
  }
});
