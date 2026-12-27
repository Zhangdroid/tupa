import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vite-plus/test';
import { sqliteDatabase } from './local';

it('puts the trips and expenses that are already there on their own days, and changes nothing else', async () => {
  const migrations = fileURLToPath(new URL('./migrations', import.meta.url));
  const root = mkdtempSync(join(tmpdir(), 'tupa-days-'));
  const until = (next: string) => {
    const some = join(root, next);
    mkdirSync(some);
    for (const name of readdirSync(migrations).filter((n) => n.endsWith('.sql') && n < next))
      copyFileSync(join(migrations, name), join(some, name));
    return some;
  };

  const written = '2026-12-01T08:00:00.000Z';
  const record = (id: string, type: string, payload: object): [string, ...string[]] => [
    `INSERT INTO records(zone,id,type,doc,op,stamp,occurred,deleted,search)
     VALUES('trip',?,?,?,?,'stamp',?,0,'words')`,
    ...[id, type, JSON.stringify({ id, type, payload }), `op-${id}`, written],
  ];
  let store = sqliteDatabase(root, until('0041'));
  const { db } = store;
  const kept = () =>
    Promise.all(
      [
        'SELECT zone,id,type,doc,op,stamp,deleted,search FROM records ORDER BY id',
        'SELECT * FROM changes ORDER BY seq',
        'SELECT * FROM memory_jobs ORDER BY id',
        "SELECT name,sql FROM sqlite_master WHERE type='trigger' ORDER BY name",
      ].map((sql) => store.db.all(sql)),
    );
  try {
    await db.batch([
      [
        `INSERT INTO users(id,email,pass,name,quota,created)
        VALUES('owner','owner@example.test','','Owner',0,0)`,
      ],
      ["INSERT INTO spaces VALUES('s','owner')"],
      ["INSERT INTO zones VALUES('trip','s','Trip')"],
      record('a-trip', 'tupa.trip', { tripV1: { startDay: '2026-12-24' } }),
      record('b-bought', 'tupa.purchase', { purchase: { day: '2026-12-25' } }),
      record('c-paid', 'tupa.repayment', { repayment: { day: '2026-12-26' } }),
      record('d-note', 'tupa.note', { title: 'Tickets' }),
    ]);
    const before = await kept();
    store.close?.();
    store = sqliteDatabase(root, until('0043'));
    expect(await kept()).toEqual(before);
    expect(await store.db.all('SELECT id,occurred FROM records ORDER BY id')).toEqual([
      { id: 'a-trip', occurred: '2026-12-24T00:00:00.000Z' },
      { id: 'b-bought', occurred: '2026-12-25T00:00:00.000Z' },
      { id: 'c-paid', occurred: '2026-12-26T00:00:00.000Z' },
      { id: 'd-note', occurred: written },
    ]);
    store.close?.();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
