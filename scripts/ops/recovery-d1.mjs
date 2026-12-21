import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { backup } from './recovery-core.mjs';

const folder = fileURLToPath(new URL('../../server/storage/migrations/', import.meta.url));
function check(ok, reason) {
  if (!ok) throw Error(reason);
}

// No client-supplied SQL. Only SELECT statements generated below reach D1.
export function d1Reader(database, env, request = fetch) {
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = env;
  check(
    env.TUPA_D1_STOPPED === '1' &&
      token &&
      /^[a-f0-9]{32}$/i.test(account) &&
      /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(database),
    'invalid_d1_settings',
  );
  const url =
    'https://api.cloudflare.com/client/v4/accounts/' +
    account +
    '/d1/database/' +
    database +
    '/query';
  return async (sql) => {
    check(sql.startsWith('SELECT ') && !sql.includes(';'), 'invalid_query');
    const response = await request(url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(60000),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sql }),
    });
    check(response.ok, 'd1_read_failed');
    const data = await response.json();
    const row = data.result?.[0];
    check(
      data.success && data.result.length === 1 && row.success && Array.isArray(row.results),
      'invalid_d1_response',
    );
    return row.results;
  };
}

function quote(name) {
  check(/^[a-z_][a-z_0-9]*$/i.test(name), 'invalid_identifier');
  return '"' + name + '"';
}

async function copyDatabase(path, read) {
  const db = new DatabaseSync(path);
  try {
    const migrations = (await readdir(folder)).filter((name) => name.endsWith('.sql')).sort();
    const applied = async () =>
      (await read('SELECT name FROM d1_migrations ORDER BY name')).map((row) => row.name);
    check(isDeepStrictEqual(await applied(), migrations), 'incompatible_migrations');
    db.exec('PRAGMA foreign_keys=OFF; BEGIN; CREATE TABLE migrations(name TEXT PRIMARY KEY)');
    for (const name of migrations) {
      db.exec(await readFile(join(folder, name), 'utf8'));
      db.prepare('INSERT INTO migrations VALUES(?)').run(name);
    }
    // Recreate only trusted release triggers. Preserve the original feed and indexes.
    const triggers = db
      .prepare("SELECT name,sql FROM sqlite_schema WHERE type='trigger' ORDER BY rowid")
      .all();
    for (const { name } of triggers) db.exec('DROP TRIGGER ' + quote(name));
    const schema = db.prepare("SELECT name,type FROM pragma_table_list WHERE schema='main'").all();
    const tables = schema
      .filter(
        ({ type, name }) =>
          type === 'table' && name !== 'migrations' && !name.startsWith('sqlite_'),
      )
      .map((row) => row.name)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const remote = await read("SELECT name FROM sqlite_schema WHERE type='table'");
    const known = new Set(schema.map((row) => row.name).filter((name) => name !== 'migrations'));
    check(
      remote.every(
        ({ name }) =>
          known.has(name) ||
          name === 'd1_migrations' ||
          name.startsWith('sqlite_') ||
          name.startsWith('_cf_'),
      ),
      'unsupported_remote_table',
    );
    for (const name of tables) db.exec('DELETE FROM ' + quote(name));
    // Compare a second full scan to the copy. Writers must already be stopped.
    async function scan(copy) {
      const hash = createHash('sha256');
      for (const name of tables) {
        const table = quote(name);
        const columns = db
          .prepare('PRAGMA table_info(' + table + ')')
          .all()
          .map((row) => row.name);
        const insert = db.prepare(
          'INSERT INTO ' +
            table +
            ' (' +
            columns.map(quote).join(',') +
            ') VALUES (' +
            columns.map(() => '?').join(',') +
            ')',
        );
        const count = (await read('SELECT COUNT(*) AS n FROM ' + table))[0].n;
        let seen = 0,
          last;
        while (seen < count) {
          const rows = await read(
            'SELECT rowid AS _position,* FROM ' +
              table +
              (last === undefined ? '' : ' WHERE rowid>' + last) +
              ' ORDER BY rowid LIMIT 32',
          );
          check(rows.length, 'source_changed');
          for (const row of rows) {
            check(
              Number.isSafeInteger(row._position) && (last === undefined || row._position > last),
              'invalid_cursor',
            );
            last = row._position;
            const values = columns.map((col) => row[col]);
            check(
              Object.keys(row).length === columns.length + 1 &&
                values.every((v) => v === null || typeof v === 'string' || Number.isSafeInteger(v)),
              'unsupported_d1_row',
            );
            hash.update(JSON.stringify([name, last, values]));
            if (copy) insert.run(...values);
            seen++;
          }
        }
        check(count === seen, 'source_changed');
      }
      const sequences = await read(
        "SELECT name,seq FROM sqlite_sequence WHERE name IN ('changes','audit','memory_parts') ORDER BY name",
      );
      for (const { name, seq } of sequences) {
        check(Number.isSafeInteger(seq) && seq >= 0, 'invalid_sequence');
        hash.update(JSON.stringify([name, seq]));
        if (copy) {
          const row = db.prepare('SELECT seq FROM sqlite_sequence WHERE name=?').get(name);
          check(!row || row.seq <= seq, 'invalid_sequence');
          db.prepare('DELETE FROM sqlite_sequence WHERE name=?').run(name);
          db.prepare('INSERT INTO sqlite_sequence VALUES(?,?)').run(name, seq);
        }
      }
      return hash.digest('hex');
    }
    const hash = await scan(true);
    check(
      hash === (await scan(false)) && isDeepStrictEqual(await applied(), migrations),
      'source_changed',
    );
    for (const { sql } of triggers) db.exec(sql);
    for (const name of ['record_fts', 'memory_fts']) {
      db.exec('INSERT INTO ' + name + '(' + name + ") VALUES('rebuild')");
      db.exec('INSERT INTO ' + name + '(' + name + ",rank) VALUES('integrity-check',1)");
    }
    check(!db.prepare('PRAGMA foreign_key_check').get(), 'broken_foreign_key');
    db.exec('COMMIT');
  } finally {
    db.close();
  }
}

export async function snapshotD1(read, objects, destination) {
  const root = await mkdtemp(join(tmpdir(), 'tupa-d1-'));
  try {
    await copyDatabase(join(root, 'cloud.sqlite'), read);
    return await backup(root, destination, objects);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

export async function backupD1(database, destination) {
  const read = d1Reader(database, process.env);
  const { s3 } = await import(new URL('../../dist/recovery-s3.mjs', import.meta.url).href);
  return snapshotD1(read, s3(process.env, fetch, true).storage, destination);
}
