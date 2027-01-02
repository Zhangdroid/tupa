// Disposable host-side layout comparison. No user files or attachment bytes.
import { strict as assert } from 'node:assert';
import { mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const fixture = JSON.parse(readFileSync(new URL('zone.json', import.meta.url), 'utf8'));
const stage = readFileSync(new URL('stage.sql', import.meta.url), 'utf8');
const native = Object.fromEntries(
  [
    ...readFileSync(new URL('native.sql', import.meta.url), 'utf8').matchAll(
      /^-- @(\w+)\n([^;]+);/gm,
    ),
  ].map(([, name, sql]) => [name, sql]),
);
const folder = mkdtempSync(join(tmpdir(), 'tupa-layout-'));
const target = join(folder, 'staged.sqlite');
const ids = Array.from({ length: 1000 }, (_, i) => 'trip-' + i);
const file = (id) => join(folder, id + '.json');
const load = (id) => JSON.parse(readFileSync(file(id), 'utf8'));
function measure(work) {
  const start = performance.now();
  work();
  return Math.round((performance.now() - start) * 100) / 100;
}
const median = (times) => times.toSorted((a, b) => a - b)[Math.floor(times.length / 2)];
let db = new DatabaseSync(target);
try {
  db.exec('CREATE TEMP TABLE source(profile,zone,held,body)');
  const insert = db.prepare('INSERT INTO source VALUES(?,?,?,?)');
  for (const zoneId of ids) {
    const base = {};
    for (let i = 0; i < 100; i++) {
      const id = i === 0 ? 'ticket' : 'note-' + i;
      const type = i === 1 ? 'tupa.trip' : i === 2 ? 'tupa.participant' : 'tupa.note';
      base[id] = { ...fixture.base.ticket, zoneId, id, type, deleted: i === 0 };
    }
    const body = JSON.stringify({ ...fixture, base });
    writeFileSync(file(zoneId), body);
    insert.run('profile', zoneId, 0, body);
  }
  const importMs = measure(() => db.exec('BEGIN IMMEDIATE;\n' + stage + '\nCOMMIT;'));
  db.close();
  const files = { bytes: ids.reduce((sum, id) => sum + statSync(file(id)).size, 0) };
  const sqlite = { bytes: statSync(target).size, importMs };
  // Both paths return the same live records in binary ID order. The fixture uses ASCII IDs.
  const fromFile = ({ base }) =>
    Object.keys(base)
      .sort()
      .filter((id) => !base[id].deleted)
      .slice(0, 30)
      .map((id) => base[id]);
  let page;
  const fromDatabase = (zone) => page.all('profile', zone).map(({ record }) => JSON.parse(record));
  let expected, actual;
  // Keep the cost of today's eager startup separate from the matched page reads below.
  files.openMs = measure(() => {
    const all = ids.map(load);
    expected = fromFile(all[0]);
  });
  sqlite.openMs = measure(() => {
    db = new DatabaseSync(target);
    page = db.prepare(`SELECT record FROM confirmed WHERE profile=? AND zone=?
      AND json_extract(record,'$.deleted')=0 ORDER BY id LIMIT 30`);
    actual = fromDatabase(ids[0]);
  });
  assert.equal(expected.length, 30);
  assert.deepEqual(actual, expected);
  sqlite.indexMs = measure(() => db.exec(native.indexTypes));
  sqlite.bytes = statSync(target).size;
  db.close();
  let catalog;
  sqlite.catalogMs = measure(() => {
    db = new DatabaseSync(target);
    catalog = db
      .prepare(native.catalog)
      .all('tupa.trip', 'profile')
      .map(({ body }) => JSON.parse(body));
  });
  assert.equal(catalog.length, ids.length);
  for (const zone of catalog) {
    assert.deepEqual(Object.keys(zone.base).sort(), ['note-1', 'note-2', 'ticket']);
    assert.deepEqual(zone.queue, fixture.queue);
  }
  let detail;
  sqlite.detailMs = measure(() => {
    detail = JSON.parse(db.prepare(native.detail).get('profile', ids[0]).body);
  });
  assert.deepEqual(detail, load(ids[0]));
  page = db.prepare(`SELECT record FROM confirmed WHERE profile=? AND zone=?
      AND json_extract(record,'$.deleted')=0 ORDER BY id LIMIT 30`);
  const fileReads = [],
    sqlReads = [];
  for (let i = 1; i <= 31; i++) {
    const zone = ids[i * 31];
    const readFile = () =>
      fileReads.push(
        measure(() => {
          expected = fromFile(load(zone));
        }),
      );
    const readDatabase = () =>
      sqlReads.push(
        measure(() => {
          actual = fromDatabase(zone);
        }),
      );
    for (const run of i % 2 ? [readFile, readDatabase] : [readDatabase, readFile]) run();
    assert.equal(expected.length, 30);
    assert.deepEqual(actual, expected);
  }
  files.pageMs = median(fileReads);
  sqlite.pageMs = median(sqlReads);
  assert.equal(db.prepare('SELECT count(*) AS total FROM confirmed').get().total, 100000);
  const append = db.prepare('INSERT INTO pending VALUES(?,?,?,?,?)');
  const advance = db.prepare(
    "UPDATE replica SET metadata=json_set(metadata,'$.clock',?) WHERE profile=? AND zone=?",
  );
  const filesMs = [],
    sqlMs = [];
  const current = load(ids[0]);
  for (let i = 0; i < 31; i++) {
    const clock = String(1700000000001 + i) + '-000000-phone';
    const edit = { ...fixture.queue[0], op: 'extra-' + i, clock };
    current.queue.push(edit);
    current.clock = clock;
    filesMs.push(
      measure(() => {
        writeFileSync(file('next'), JSON.stringify(current), { flush: true });
        renameSync(file('next'), file(ids[0]));
      }),
    );
    sqlMs.push(
      measure(() => {
        db.exec('BEGIN IMMEDIATE');
        advance.run(clock, 'profile', ids[0]);
        append.run('profile', ids[0], i + 2, edit.op, JSON.stringify(edit));
        db.exec('COMMIT');
      }),
    );
  }
  files.editMs = median(filesMs);
  sqlite.editMs = median(sqlMs);
  db.close();
  db = new DatabaseSync(target, { readOnly: true });
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  const rollback = db.prepare('SELECT body FROM rollback_copy WHERE profile=? AND zone=?');
  for (const id of ids) assert.deepEqual(JSON.parse(rollback.get('profile', id).body), load(id));
  console.log({ trips: ids.length, records: 100000, files, sqlite });
} finally {
  if (db.isOpen) db.close();
  rmSync(folder, { recursive: true, force: true });
}
