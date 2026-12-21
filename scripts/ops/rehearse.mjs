import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs, promisify } from 'node:util';
import {
  backup,
  inspectInstallation,
  restore,
  upgrade,
  sameInstallation,
} from './recovery-core.mjs';

const release = fileURLToPath(new URL('../../server/storage/migrations/', import.meta.url));
const execute = promisify(execFile);
const problems = new Set([
  'unclean_database',
  'unsafe_directory',
  'unsafe_entry',
  'missing_database',
  'source_changed',
  'database_corrupt',
  'broken_foreign_key',
  'unknown_database',
  'incompatible_migrations',
  'missing_table',
  'missing_or_corrupt_object',
  'archive_mismatch',
  'rollback_mismatch',
  'unexpected_sidecar',
  'unexpected_archive_entry',
  'unsafe_staging',
  'no_snapshot',
  'ambiguous_snapshot',
  'stale_snapshot',
  'invalid_snapshot_time',
  'schema_drift',
  'changed_data',
  'invalid_migration',
]);

function check(condition, reason) {
  if (!condition) throw Error(reason);
}

async function vault(...args) {
  const command = fileURLToPath(new URL('./vault.mjs', import.meta.url));
  const { stdout } = await execute(process.execPath, [command, ...args], {
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  });
  return JSON.parse(stdout);
}

export async function newestArchive(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const copies = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    check(entry.isDirectory(), 'unsafe_entry');
    const path = join(directory, entry.name);
    const file = await lstat(join(path, 'manifest.json'));
    check(file.isFile() && file.nlink === 1, 'unsafe_entry');
    copies.push({ path, time: file.mtimeMs });
  }
  return copies;
}

export function latest(copies, hours) {
  check(copies.length, 'no_snapshot');
  const now = Date.now();
  check(
    copies.every(({ time }) => Number.isFinite(time) && time <= now),
    'invalid_snapshot_time',
  );
  copies.sort((a, b) => b.time - a.time);
  check(copies.length === 1 || copies[0].time !== copies[1].time, 'ambiguous_snapshot');
  check(now - copies[0].time <= hours * 3600000, 'stale_snapshot');
  return copies[0];
}

async function materialize(options, root) {
  const target = join(root, 'restored');
  if (options['vault-latest']) {
    const { items } = await vault('list');
    const chosen = latest(
      items.map(({ id, time }) => ({ id, time: Date.parse(time) })),
      options['max-age-hours'],
    );
    check(/^[0-9a-f]{64}$/.test(chosen.id), 'no_snapshot');
    const result = await vault('restore', chosen.id, target);
    check(result.snapshot === chosen.id, 'archive_mismatch');
  } else {
    let archive = options.archive;
    if (options['latest-archive']) {
      archive = latest(
        await newestArchive(options['latest-archive']),
        options['max-age-hours'],
      ).path;
    }
    if (options.data) {
      archive = join(root, 'snapshot');
      await backup(options.data, archive);
    }
    await restore(archive, target);
  }
  return target;
}

function definitions(db) {
  return db
    .prepare(`SELECT type,name,sql FROM sqlite_schema
    WHERE name NOT GLOB 'sqlite_*' AND name!='migrations' ORDER BY type,name`)
    .all();
}

// Only release SQL is executed. The old database is never opened in place.
// Compare pre-existing columns so additive migrations can introduce defaults.
async function inspectCopy(directory, previous) {
  const info = await inspectInstallation(directory);
  const expected = new DatabaseSync(':memory:');
  const db = new DatabaseSync(join(directory, 'cloud.sqlite'), { readOnly: true });
  try {
    const names = (await readdir(release)).filter((name) => name.endsWith('.sql')).sort();
    const applied = db
      .prepare('SELECT name FROM migrations ORDER BY name')
      .all()
      .map((row) => row.name);
    check(isDeepStrictEqual(names.slice(0, applied.length), applied), 'incompatible_migrations');
    for (const name of applied) {
      const path = join(release, name);
      check((await lstat(path)).isFile(), 'invalid_migration');
      expected.exec(await readFile(path, 'utf8'));
    }
    check(isDeepStrictEqual(definitions(expected), definitions(db)), 'schema_drift');
    const queries = previous?.queries ?? [];
    if (!previous) {
      const quote = (name) => {
        check(/^[a-z_][a-z_0-9]*$/i.test(name), 'invalid_migration');
        return '"' + name + '"';
      };
      const tables = expected
        .prepare(`SELECT name FROM pragma_table_list
        WHERE schema='main' AND type='table' AND name NOT GLOB 'sqlite_*' ORDER BY name`)
        .all();
      for (const { name } of tables) {
        const table = quote(name);
        const columns = expected.prepare('PRAGMA table_info(' + table + ')').all();
        const keys = columns.filter((column) => column.pk).sort((a, b) => a.pk - b.pk);
        const list = (fields) => fields.map((field) => quote(field.name)).join(',');
        queries.push({
          table: name,
          select: 'SELECT ' + list(columns) + ' FROM main.' + table,
          order: ' ORDER BY ' + (keys.length ? list(keys) : 'rowid'),
        });
      }
    }
    const hash = createHash('sha256');
    for (const { table, select, order } of queries) {
      let filter = '';
      if (table === 'memory_jobs' && previous?.backfill) {
        // 0015 queues new work. Compare every pre-existing job, including its
        // lease and retry state, while allowing keys absent from the snapshot.
        db.prepare('ATTACH DATABASE ? AS before_upgrade').run(previous.snapshot);
        filter = ` WHERE EXISTS (SELECT 1 FROM before_upgrade.memory_jobs AS prior
                    WHERE prior.zone=memory_jobs.zone AND prior.id=memory_jobs.id)`;
      }
      hash.update(select + order + '\n');
      for (const row of db.prepare(select + filter + order).iterate())
        hash.update(JSON.stringify(row) + '\n');
    }
    const fingerprint = hash.digest('hex');
    if (previous) {
      check(!info.pendingMigrations, 'incompatible_migrations');
      check(previous.fingerprint === fingerprint, 'changed_data');
    }
    return {
      queries,
      fingerprint,
      backfill: names.slice(applied.length).includes('0015_memory_documents.sql'),
      snapshot: join(directory, 'cloud.sqlite'),
      pending: info.pendingMigrations,
      applied: applied.length,
    };
  } finally {
    db.close();
    expected.close();
  }
}

function settings(args) {
  const { values, tokens } = parseArgs({
    args,
    tokens: true,
    options: {
      data: { type: 'string' },
      archive: { type: 'string' },
      'rollback-archive': { type: 'string' },
      'latest-archive': { type: 'string' },
      'vault-latest': { type: 'boolean' },
      'max-age-hours': { type: 'string' },
      check: { type: 'boolean' },
    },
  });
  check(new Set(tokens.map((t) => t.name)).size === tokens.length, 'duplicate_option');
  const sources = ['data', 'archive', 'latest-archive', 'vault-latest'].filter(
    (key) => key in values,
  );
  check(sources.length === 1 && values[sources[0]], 'missing_source');
  const scheduled = values['vault-latest'] || values['latest-archive'];
  const age = values['max-age-hours'];
  check(
    scheduled
      ? /^[1-9]\d*$/.test(age) && Number.isSafeInteger(Number(age) * 3600000) && !values.check
      : age === undefined,
    'invalid_age',
  );
  if ('rollback-archive' in values)
    check(values.data && values['rollback-archive'] && !values.check, 'invalid_rollback');
  return values;
}

export async function rehearsalReport(args) {
  const report = { version: 1, ok: false, stage: 'arguments' };
  let scratch;
  try {
    const options = settings(args);
    report.mode = options.check ? 'check' : 'rehearsal';
    report.stage = 'staging';
    const base = await realpath(tmpdir());
    const source =
      options.data ?? options.archive ?? options['latest-archive'] ?? process.env.RESTIC_REPOSITORY;
    const rollback = options['rollback-archive'];
    if (rollback) report.mode = 'rollback';
    const roots = options['vault-latest'] && !isAbsolute(source ?? '') ? [] : [source];
    if (rollback) roots.push(rollback);
    for (const input of roots) {
      check((await lstat(input)).isDirectory(), 'unsafe_directory');
      const distance = relative(await realpath(input), base);
      check(
        isAbsolute(distance) || distance === '..' || distance.startsWith('..' + sep),
        'unsafe_staging',
      );
    }
    scratch = await mkdtemp(join(base, 'tupa-rehearsal-'));
    try {
      report.stage = 'restore';
      const restored = await materialize(options, scratch);
      report.stage = 'compatibility';
      const before = await inspectCopy(restored);
      report.appliedMigrations = before.applied;
      report.pendingMigrations = before.pending;
      if (!options.check) {
        report.stage = 'migration';
        const candidate = join(scratch, 'candidate');
        await upgrade(restored, candidate);
        report.stage = 'verification';
        await inspectCopy(candidate, before);
        if (rollback) {
          report.stage = 'rollback';
          const recovered = join(scratch, 'rollback');
          await restore(rollback, recovered);
          // Use the untouched snapshot data, not the working database which may
          // have created SQLite sidecars during compatibility checks.
          check(
            await sameInstallation(join(scratch, 'snapshot', 'data'), recovered),
            'rollback_mismatch',
          );
          const after = await inspectCopy(recovered);
          check(
            after.applied === before.applied && after.fingerprint === before.fingerprint,
            'rollback_mismatch',
          );
          report.rollbackVerified = true;
        }
      }
      report.stage = 'complete';
    } finally {
      await rm(scratch, { recursive: true, force: true }).catch(() => {
        report.stage = 'cleanup';
        throw Error('cleanup_failed');
      });
    }
    report.ok = true;
  } catch (error) {
    report.issue = problems.has(error.message) ? error.message : report.stage + '_failed';
  }
  return report;
}

export async function rehearse(args) {
  const report = await rehearsalReport(args);
  if (!report.ok) process.exitCode = report.stage === 'arguments' ? 2 : 1;
  console.log(JSON.stringify(report));
}
