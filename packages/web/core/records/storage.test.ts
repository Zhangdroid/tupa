import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { core } from '@tupa/sdk/core';
import { expect, it } from 'vite-plus/test';
import fixture from '../../../shared/sync-core/zone.json';

const stage = readFileSync(new URL('../../../shared/sync-core/stage.sql', import.meta.url), 'utf8');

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
  const source = JSON.stringify({ ...fixture, paused });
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
      { held: 0, body: { ...fixture, paused } },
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
    expect(rollback()[0]!.body).toEqual({ ...fixture, paused });
    append(JSON.stringify(next));
    expect(rollback()).toEqual([
      { held: 0, body: { ...fixture, paused, clock: next.clock, queue: [...queue, next] } },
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
    { base: [] },
    { uploads: {} },
    { uploads: ['bad'] },
    { clock: null },
    { cursor: -1 },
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
