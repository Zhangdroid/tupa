import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { core } from '@tupa/sdk/core';
import { expect, it } from 'vite-plus/test';

const stage = readFileSync(
  new URL('../../../../shared/sync-core/stage.sql', import.meta.url),
  'utf8',
);

it('rehearses native SQLite import on copies, including a crash before held-file cleanup', () => {
  const folder = mkdtempSync(join(tmpdir(), 'tupa-stage-'));
  const target = join(folder, 'copy.sqlite');
  const file = join(folder, 'trip.json');
  const hash = 'a'.repeat(64);
  const clock = '1700000000000-000001-phone';
  const record = { id: 'ticket', zoneId: 'trip', deleted: true, clocks: { deleted: clock } };
  const queue = [
    { op: 'one', id: 'ticket', clock, patch: { assetId: hash } },
    { op: 'two', id: 'ticket', clock, deleted: false, patch: {} },
  ];
  const source = JSON.stringify({
    base: { ticket: record },
    queue,
    clock,
    cursor: 51,
    joined: { role: 'edit' },
    uploads: [hash],
  });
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
          ? { clock }
          : {
              clock,
              cursor: 51,
              joined: { role: 'edit' },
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
    expect(readFileSync(file, 'utf8')).toBe(source);
  } finally {
    db.close();
    rmSync(folder, { recursive: true, force: true });
  }
});
