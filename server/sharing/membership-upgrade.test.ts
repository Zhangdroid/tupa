import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vite-plus/test';
import { sqliteDatabase } from '../storage/local';

it('takes a zone-local baseline once for existing members and renews it only on rejoin', async () => {
  const migrations = fileURLToPath(new URL('../storage/migrations', import.meta.url));
  const root = mkdtempSync(join(tmpdir(), 'tupa-membership-'));
  const old = join(root, 'legacy');
  mkdirSync(old);
  for (const name of readdirSync(migrations).filter((n) => n.endsWith('.sql') && n < '0036'))
    copyFileSync(join(migrations, name), join(old, name));

  const member = `INSERT INTO zone_members(zone,user,role,app,record,invite,joined)
    VALUES('trip','lin','view','trip','header','link',?)`;
  const change = "INSERT INTO changes(zone,id,doc,op) VALUES(?,'header','{}',?)";
  let store = sqliteDatabase(root, old);
  const read = () => store.db.all('SELECT zone,user,role,joined,joined_seq FROM zone_members');
  try {
    await store.db.batch([
      [
        `INSERT INTO users(id,email,pass,name,quota,created)
        VALUES('owner','owner@example.test','','Owner',0,0),('lin','lin@example.test','','Lin',0,0)`,
      ],
      ["INSERT INTO spaces VALUES('s','owner')"],
      ["INSERT INTO zones VALUES('trip','s','Trip'),('other','s','Other')"],
      [change, 'trip', 'first'],
      [member, 10],
      [change, 'trip', 'second'],
      [change, 'other', 'third'],
    ]);
    const before = await store.db.all('SELECT * FROM changes ORDER BY seq');
    const audit = await store.db.all('SELECT * FROM audit ORDER BY seq');
    store.close?.();
    store = sqliteDatabase(root, migrations);
    const baseline = { zone: 'trip', user: 'lin', role: 'view', joined: 10, joined_seq: 2 };
    expect(await read()).toEqual([baseline]);
    expect(await store.db.all('SELECT * FROM changes ORDER BY seq')).toEqual(before);
    expect(await store.db.all('SELECT * FROM audit ORDER BY seq')).toEqual(audit);

    await store.db.run(change, 'trip', 'fourth');
    await store.db.run("UPDATE zone_members SET role='edit' WHERE user='lin'");
    store.close?.();
    store = sqliteDatabase(root, migrations);
    expect(await read()).toEqual([{ ...baseline, role: 'edit' }]);
    await store.db.batch([["DELETE FROM zone_members WHERE user='lin'"], [member, 20]]);
    expect(await read()).toEqual([{ ...baseline, joined: 20, joined_seq: 4 }]);
    expect(await store.db.all('PRAGMA foreign_key_check')).toEqual([]);
  } finally {
    store.close?.();
    rmSync(root, { recursive: true, force: true });
  }
});
