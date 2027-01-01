import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  mkdirSync,
  symlinkSync,
  unlinkSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { core } from '@tupa/sdk/core';
import { expect, it } from 'vite-plus/test';
import fixture from '../../../shared/sync-core/zone.json';

const stage = readFileSync(new URL('../../../shared/sync-core/stage.sql', import.meta.url), 'utf8');

it('checks private native copies including held upload bytes, without disclosing their paths', () => {
  const folder = mkdtempSync(join(tmpdir(), 'tupa-offline-copy-'));
  const script = fileURLToPath(new URL('../../../shared/sync-core/rehearse.mjs', import.meta.url));
  const run = () => spawnSync(process.execPath, [script, folder], { encoding: 'utf8' });
  const data = 'private boarding pass';
  const hash = createHash('sha256').update(data).digest('hex');
  const file = join(folder, 'files', 'trip', hash);
  const held = join(folder, 'trip.held');
  const original = JSON.stringify({ ...fixture, uploads: [hash] });
  const reject = () => {
    const { status, stdout, stderr } = run();
    expect(status).toBe(1);
    expect(stdout).toBe('');
    for (const value of [folder, hash, 'ticket', data]) expect(stderr).not.toContain(value);
  };
  try {
    writeFileSync(held, original);
    reject();
    mkdirSync(join(folder, 'files', 'trip'), { recursive: true });
    writeFileSync(file, 'wrong');
    reject();
    writeFileSync(file, data);
    const result = run();
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toEqual({
      active: 0,
      held: 1,
      records: 0,
      edits: 2,
      sources: 1,
    });
    expect(readFileSync(held, 'utf8')).toBe(original);
    writeFileSync(join(folder, 'trip.json'), original);
    reject();
    unlinkSync(held);
    expect(JSON.parse(run().stdout)).toEqual({
      active: 1,
      held: 0,
      records: 1,
      edits: 2,
      sources: 1,
    });
    unlinkSync(file);
    symlinkSync(join(folder, 'trip.json'), file);
    reject();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

it('rehearses native SQLite import on copies, including a crash before held-file cleanup', () => {
  const folder = mkdtempSync(join(tmpdir(), 'tupa-stage-'));
  const target = join(folder, 'copy.sqlite');
  const file = join(folder, 'trip.json');
  const {
    clock,
    queue,
    base: { ticket: record },
    uploads: [hash],
    joined,
  } = fixture;
  const paused = ['ticket'];
  const checkpoint = 'b'.repeat(32);
  const active = { ...fixture, paused, checkpoint };
  const source = JSON.stringify(active);
  writeFileSync(file, source);
  let db = new DatabaseSync(target);
  const prepare = () => {
    db.exec(`CREATE TEMP TABLE source(
      profile TEXT, zone TEXT, held INTEGER, body TEXT NOT NULL
      CHECK(json_type(body,'$.queue') IS 'array' AND json_type(body,'$.base') IS 'object')
    )`);
    const add = db.prepare('INSERT INTO source VALUES (?, ?, ?, ?)');
    add.run('host-a/account/trip', 'trip', 0, readFileSync(file, 'utf8'));
    add.run('host-b/account/trip', 'trip', 1, source);
    db.exec('BEGIN IMMEDIATE');
    db.exec(stage);
  };
  try {
    prepare();
    db.close(); // Process exit before COMMIT. Reopen the destination from disk.
    db = new DatabaseSync(target);
    expect(db.prepare('SELECT name FROM sqlite_master').all()).toEqual([]);
    prepare();
    db.exec('COMMIT');
    db.close();
    db = new DatabaseSync(target);
    expect(db.prepare('PRAGMA integrity_check').get()).toMatchObject({ integrity_check: 'ok' });
    expect(db.prepare('SELECT profile, record FROM confirmed').all()).toEqual([
      { profile: 'host-a/account/trip', record: JSON.stringify(record) },
    ]);
    for (const row of db.prepare('SELECT * FROM replica').all()) {
      const held = Number(row.held);
      expect(core().tupa_admit(held, 0)).toBe(1 - held);
      expect(JSON.parse(String(row.metadata))).toEqual(
        held
          ? { clock, paused }
          : {
              clock,
              cursor: 51,
              checkpoint,
              joined,
              paused,
            },
      );
      expect(db.prepare('SELECT hash FROM uploads WHERE profile=?').all(row.profile!)).toEqual([
        { hash },
      ]);
      expect(
        db
          .prepare('SELECT edit FROM pending WHERE profile=? ORDER BY position')
          .all(row.profile!)
          .map(({ edit }) => JSON.parse(String(edit))),
      ).toEqual(queue);
    }
    const rollback = () =>
      db
        .prepare('SELECT held,body FROM rollback_copy ORDER BY profile')
        .all()
        .map(({ held, body }) => ({ held, body: JSON.parse(String(body)) }));
    const locked = { clock, paused, cursor: 0, queue, uploads: [hash], base: {} };
    expect(rollback()).toEqual([
      { held: 0, body: active },
      { held: 1, body: locked },
    ]);

    // An edit and its source reference must commit together, even under disk pressure.
    const next = { ...queue[0], op: 'three', clock: '1700000000000-000003-phone' };
    const append = (data: string) => {
      db.exec('BEGIN IMMEDIATE');
      db.prepare('UPDATE replica SET metadata=json_set(metadata, ? , ?) WHERE held=0').run(
        '$.clock',
        next.clock,
      );
      db.prepare('INSERT INTO pending VALUES(?,?,?,?,?)').run(
        'host-a/account/trip',
        'trip',
        2,
        next.op,
        data,
      );
      db.exec('COMMIT');
    };
    const size = db.prepare('PRAGMA page_count').get()!.page_count;
    db.exec('PRAGMA max_page_count=' + String(size));
    expect(() => append(JSON.stringify({ ...next, patch: { title: 'x'.repeat(65536) } }))).toThrow(
      /full/,
    );
    db.close();
    db = new DatabaseSync(target);
    expect(rollback()[0]!.body).toEqual(active);
    append(JSON.stringify(next));
    expect(rollback()).toEqual([
      { held: 0, body: { ...active, clock: next.clock, queue: [...queue, next] } },
      { held: 1, body: locked },
    ]);
    expect(readFileSync(file, 'utf8')).toBe(source);
  } finally {
    db.close();
    rmSync(folder, { recursive: true, force: true });
  }
});

it('fails closed on damaged native copies instead of losing work in the import', () => {
  for (const broken of [
    { queue: null },
    { queue: [JSON.stringify(fixture.queue[0])] },
    { queue: [{ ...fixture.queue[0], deleted: 1 }] },
    { queue: [{ ...fixture.queue[0], expected: 42 }] },
    { queue: [{ ...fixture.queue[0], type: true }] },
    { queue: [{ ...fixture.queue[0], unset: ['tag', null] }] },
    { base: { ticket: JSON.stringify(fixture.base.ticket) } },
    { base: { ticket: { ...fixture.base.ticket, schemaVersion: 2 ** 31 } } },
    { base: { ticket: { ...fixture.base.ticket, clocks: { deleted: 5 } } } },
    { base: { ticket: { ...fixture.base.ticket, payload: [] } } },
    { base: { ticket: { ...fixture.base.ticket, type: null } } },
    { base: { ticket: { ...fixture.base.ticket, updatedBy: null } } },
    { base: { ticket: { ...fixture.base.ticket, createdAt: 42 } } },
    { joined: { ...fixture.joined, role: 'owner' } },
    { joined: { role: 'view', owner: {} } },
    { types: ['tupa.note', null] },
    { added: 'tupa.note' },
    { base: [] },
    { uploads: {} },
    { uploads: ['bad'] },
    { clock: null },
    { cursor: -1 },
    { cursor: 0, checkpoint: 'b'.repeat(32) },
    { checkpoint: 'x'.repeat(32) },
    { checkpoint: null },
    { scan: 52 },
    { scan: -1 },
    { queue: [fixture.queue[0], fixture.queue[0]] },
    { queue: [{ ...fixture.queue[0], clock: null }] },
    { base: { ticket: { ...fixture.base.ticket, zoneId: 'other' } } },
  ]) {
    const db = new DatabaseSync(':memory:');
    try {
      db.exec('CREATE TEMP TABLE source(profile,zone,held,body)');
      db.prepare('INSERT INTO source VALUES (?,?,?,?)').run(
        'account',
        'trip',
        0,
        JSON.stringify({ ...fixture, ...broken }),
      );
      db.exec('BEGIN IMMEDIATE');
      expect(() => db.exec(stage)).toThrow();
      db.exec('ROLLBACK');
      expect(db.prepare('SELECT name FROM sqlite_master').all()).toEqual([]);
    } finally {
      db.close();
    }
  }
});

it('exports the current SQLite queue to a fresh private directory and verifies held sources', () => {
  const root = mkdtempSync(join(tmpdir(), 'tupa-rollback-'));
  const source = join(root, 'copy');
  const output = join(root, 'export');
  const script = fileURLToPath(new URL('../../../shared/sync-core/rehearse.mjs', import.meta.url));
  const run = (to = output) =>
    spawnSync(process.execPath, [script, '--rollback', source, to], { encoding: 'utf8' });
  const hash = createHash('sha256').update('ticket').digest('hex');
  const uploads = join(source, 'files', 'trip');
  try {
    mkdirSync(uploads, { recursive: true });
    mkdirSync(join(source, 'legacy-v1'));
    writeFileSync(join(source, 'legacy-v1', 'ready'), '1');
    writeFileSync(join(source, 'device'), 'phone');
    writeFileSync(join(uploads, hash), 'broken');
    const db = new DatabaseSync(join(source, 'records.sqlite'));
    try {
      db.exec(`CREATE TABLE owner(profile TEXT,device TEXT);
        INSERT INTO owner VALUES ('copy','phone');
        PRAGMA user_version=1;
        CREATE TEMP TABLE source(profile TEXT,zone TEXT PRIMARY KEY,held INTEGER,body TEXT);`);
      db.prepare("INSERT INTO source VALUES ('copy','trip',1,?)").run(
        JSON.stringify(fixture).replaceAll('a'.repeat(64), hash),
      );
      db.prepare("INSERT INTO source VALUES ('copy','home',0,?)").run(
        JSON.stringify({ base: {}, queue: [], cursor: 0, clock: '' }),
      );
      db.exec(stage);
      db.exec(
        `INSERT INTO pending SELECT profile,zone,2,'later',json_set(edit,'$.op','later') FROM pending WHERE position=0`,
      );
    } finally {
      db.close();
    }
    expect(run(join(source, 'invalid')).status).toBe(1);
    const failed = run();
    expect(failed.status).toBe(1);
    expect(failed.stderr).not.toContain(root);
    writeFileSync(join(uploads, hash), 'ticket');
    writeFileSync(join(source, 'trip.json'), 'conflict');
    expect(run().status).toBe(1);
    unlinkSync(join(source, 'trip.json'));
    const result = run();
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toEqual({
      active: 1,
      held: 1,
      records: 0,
      edits: 3,
      sources: 1,
    });
    expect(run().status).toBe(1);
    expect(readFileSync(join(output, 'device'), 'utf8')).toBe('phone');
    const held = JSON.parse(readFileSync(join(output, 'trip.held'), 'utf8'));
    expect(held.queue.map((edit: { op: string }) => edit.op)).toEqual(['one', 'two', 'later']);
    expect(held.joined).toBeUndefined();
    expect(held.base).toEqual({});
    expect(readFileSync(join(output, 'files', 'trip', hash), 'utf8')).toBe('ticket');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
