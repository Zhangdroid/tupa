// Run only on a private, stopped copy of one native account directory.
// The SQLite database is temporary. No record, key, file path or ID is printed.
import { createHash } from 'node:crypto';
import { constants, createReadStream, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';

const schema = readFileSync(new URL('stage.sql', import.meta.url), 'utf8');
const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
function check(ok) {
  if (!ok) throw Error('invalid_copy');
}

function inspect(path, folder = false) {
  const info = lstatSync(path, { bigint: true });
  check(folder ? info.isDirectory() : info.isFile() && info.nlink === 1n);
  return [info.ino, info.ctimeNs, info.size];
}

export async function rehearse(folder) {
  const files = new Map();
  function remember(path, directory = false) {
    const info = inspect(path, directory);
    const previous = files.get(path);
    if (previous) check(isDeepStrictEqual(previous.info, info));
    files.set(path, { info, directory });
  }
  remember(folder, true);
  const db = new DatabaseSync('');
  try {
    db.exec(`PRAGMA foreign_keys=ON;
      BEGIN IMMEDIATE;
      CREATE TEMP TABLE source(profile TEXT,zone TEXT PRIMARY KEY,held INTEGER,body TEXT);`);
    const insert = db.prepare("INSERT INTO source VALUES ('copy',?,?,?)");
    for (const name of readdirSync(folder)) {
      if (!name.endsWith('.json') && !name.endsWith('.held')) continue;
      const zone = name.slice(0, -5);
      check(/^[a-zA-Z0-9_-]+$/.test(zone));
      const path = join(folder, name);
      remember(path);
      const body = new TextDecoder('utf-8', { fatal: true }).decode(
        readFileSync(path, { flag: flags }),
      );
      insert.run(zone, Number(name.endsWith('.held')), body);
    }
    check(db.prepare('SELECT 1 FROM source LIMIT 1').get());
    db.exec(schema);
    const summary = { active: 0, held: 0, records: 0, edits: 0, sources: 0 };
    const rollback = db.prepare(
      "SELECT held, body FROM rollback_copy WHERE profile='copy' AND zone=?",
    );
    for (const { zone, body, held } of db.prepare('SELECT * FROM source').iterate()) {
      const original = JSON.parse(body);
      const restored = rollback.get(zone);
      const { queue, clock, paused, uploads = [] } = original;
      const safe = held
        ? { base: {}, cursor: 0, queue, clock, ...(paused && { paused }) }
        : original;
      const actual = JSON.parse(restored.body);
      actual.uploads.sort();
      check(
        restored.held === held && isDeepStrictEqual(actual, { ...safe, uploads: uploads.sort() }),
      );
      summary[held ? 'held' : 'active']++;
      summary.records += Object.keys(actual.base).length;
      summary.edits += queue.length;
      for (const hash of uploads) {
        const root = join(folder, 'files');
        remember(root, true);
        remember(join(root, zone), true);
        const path = join(root, zone, hash);
        remember(path);
        const digest = createHash('sha256');
        for await (const part of createReadStream(path, { flags })) digest.update(part);
        check(digest.digest('hex') === hash);
        summary.sources++;
      }
    }
    for (const [path, { info, directory }] of files)
      check(isDeepStrictEqual(info, inspect(path, directory)));
    check(!db.prepare('PRAGMA foreign_key_check').get());
    db.exec('COMMIT');
    check(db.prepare('PRAGMA integrity_check').get().integrity_check === 'ok');
    return summary;
  } finally {
    db.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    check(process.argv.length === 3);
    console.log(JSON.stringify(await rehearse(process.argv[2])));
  } catch {
    console.error(
      'Migration rehearsal failed. Check the isolated copy, pending files and available disk space.',
    );
    process.exitCode = 1;
  }
}
