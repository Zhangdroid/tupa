import { DatabaseSync } from 'node:sqlite';
import { lstat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { TupaClient } from '@tupa/sdk';
import { sqliteDriver } from '@tupa/sdk/offline';
import { ConnectorRunner } from '@tupa/sdk/connector';
import { fileConnector } from './connector-files';

async function run() {
  const [format, path, ...extra] = process.argv.slice(2);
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
    extra.length ||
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
  const file = await lstat(dbPath).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw e;
    return undefined;
  });
  if (file && (!file.isFile() || file.nlink !== 1)) throw Error('invalid_checkpoint');
  const client = new TupaClient(origin, { accessToken });
  const config = process.env.TUPA_CONNECTOR_MAPPING;
  const connector = fileConnector(format, path, config ? JSON.parse(config) : undefined);
  const db = new DatabaseSync(dbPath);
  try {
    const runner = new ConnectorRunner(
      sqliteDriver(db),
      { accountId, zoneId, origin },
      client,
      source,
      connector,
    );
    const { conflicts, ...result } = await runner.run();
    console.log(JSON.stringify({ ...result, conflicts: conflicts.length }));
    if (conflicts.length) process.exitCode = 2;
  } finally {
    db.close();
  }
}
process.umask(0o077);
try {
  await run();
} catch {
  console.error(
    'Connector failed. Check source format, account, permissions and private state. See docs/connectors.md.',
  );
  process.exitCode = 1;
}
