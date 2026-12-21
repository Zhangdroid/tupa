import { DatabaseSync } from 'node:sqlite';
import { lstat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { TupaClient } from '@tupa/sdk';
import { sqliteDriver } from '@tupa/sdk/offline';
import { ConnectorRunner } from '@tupa/sdk/connector';
import { scanInterval, scanSource, scanWhenDue } from './connector-schedule';
import { fileConnector } from './connector-files';

async function run() {
  const [format, path, ...extra] = process.argv.slice(2);
  const preview = extra.length === 1 && extra[0] === '--preview-missing';
  const interval = preview ? undefined : scanInterval(extra);
  const scheduled = extra[0] === '--due' || extra[0] === '--resume';
  const budget = process.env.TUPA_CONNECTOR_MAX_WRITES;
  if (budget !== undefined && (!/^[1-9]\d*$/.test(budget) || !Number.isSafeInteger(Number(budget))))
    throw Error('invalid_write_budget');
  const maxWrites = budget ? Number(budget) : interval ? 100 : Number.MAX_SAFE_INTEGER;
  const {
    TUPA_ORIGIN: origin,
    TUPA_CONNECTOR_ACCOUNT: accountId,
    TUPA_CONNECTOR_ZONE: zoneId,
    TUPA_CONNECTOR_SOURCE: source,
    TUPA_CONNECTOR_STATE: state,
    TUPA_CONNECTOR_TOKEN: accessToken,
  } = process.env;
  if (
    !format ||
    !path ||
    !origin ||
    !accountId ||
    !zoneId ||
    !source ||
    !state ||
    !isAbsolute(state) ||
    !accessToken
  )
    throw Error('missing_settings');
  const info = await lstat(state);
  if (!info.isDirectory() || (process.platform !== 'win32' && info.mode & 0o077))
    throw Error('private_directory_required');
  const dbPath = join(state, 'connectors.sqlite');
  const lockPath = join(state, 'connector-lock.sqlite');
  for (const path of [dbPath, lockPath]) {
    const file = await lstat(path).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'ENOENT') throw e;
      return undefined;
    });
    if (file && (!file.isFile() || file.nlink !== 1)) throw Error('invalid_checkpoint');
  }
  const controller = new AbortController();
  const stop = () => controller.abort();
  const client = new TupaClient(origin, { accessToken }, (url, init) =>
    fetch(url, {
      ...init,
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]),
    }),
  );

  const config = process.env.TUPA_CONNECTOR_MAPPING;
  const connector = fileConnector(format, path, config ? JSON.parse(config) : undefined, scheduled);
  // Serialize one operator state directory without locking the checkpoint DB.
  // SQLite releases this transaction even if the watcher is killed.
  const lock = new DatabaseSync(lockPath);
  try {
    lock.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE');
    const db = new DatabaseSync(dbPath);
    try {
      const runner = new ConnectorRunner(
        sqliteDriver(db),
        { accountId, zoneId, origin },
        client,
        source,
        connector,
      );
      if (preview) {
        let after = '',
          examined = 0,
          missing = 0;
        do {
          const result = await runner.previewMissing({ after, limit: 500 });
          after = result.next ?? '';
          examined += result.examined;
          missing += result.missing.length;
        } while (after);
        console.log(JSON.stringify({ examined, missing }));
        return;
      }
      if (interval) {
        process.once('SIGINT', stop);
        process.once('SIGTERM', stop);
      }
      if (scheduled && interval) {
        const { exit, summary } = await scanWhenDue(
          db,
          {
            origin,
            accountId,
            zoneId,
            source,
            kind: connector.kind,
            type: connector.type,
            interval,
            resume: extra[0] === '--resume',
          },
          controller.signal,
          () => runner.run({ maxWrites }),
        );
        console.log(JSON.stringify(summary));
        process.exitCode = exit;
        return;
      }
      process.exitCode = await scanSource(
        () => runner.run({ maxWrites }),
        interval,
        controller.signal,
        (summary) => console.log(JSON.stringify(summary)),
      );
    } finally {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
      db.close();
    }
  } finally {
    lock.close();
  }
}
process.umask(0o077);
try {
  await run();
} catch {
  console.error(
    'Connector failed. Check source format, account, permissions and private state. See docs/data/connectors.md.',
  );
  process.exitCode = 1;
}
