import { canonicalScope, lockRow, lockSchema, scopeKey, storageAllowed } from './access-lock';
import { BackgroundSync } from './background-sync';
import type { TupaClient } from './index';
import type { OfflineSQLite, ReplicaScope } from './offline';
import { ReminderDispatch } from './reminder-dispatch';
import { uuid7 } from './uuid';

export type ReplicaAccess = 'active' | 'cleanup' | 'locked';

export function replicaAccess(db: OfflineSQLite, scope: ReplicaScope): ReplicaAccess {
  db.exec(lockSchema);
  const row = lockRow(db, scopeKey(scope));
  if (!row || row.state === 'active') return 'active';
  return row.state === 'locked' ? 'locked' : 'cleanup';
}

/** Call on confirmed loss of this scope. Retry with the same idempotent cleanup
 * after an error or restart. The first write closes the local access gate. */
export async function revokeReplica(
  db: OfflineSQLite,
  input: ReplicaScope,
  cleanup: (scope: Readonly<ReplicaScope>) => Promise<void>,
) {
  const scope = Object.freeze(canonicalScope(input));
  const key = scopeKey(scope);
  db.exec(lockSchema);
  if (!storageAllowed(lockRow(db, key), 'revoke')) throw Error('cleanup_incomplete');
  const generation = uuid7();
  db.run(
    `INSERT INTO tupa_replica_access_v1 VALUES(?,?,'cleanup')
    ON CONFLICT(scope) DO UPDATE SET generation=excluded.generation,state='cleanup'`,
    key,
    generation,
  );
  try {
    new BackgroundSync(db, scope).unregister(scope);
    ReminderDispatch.revokeScope(db, scope);
    // Download copies only. Upload sources and outbox records are distinct.
    if (
      !scope.grantId &&
      db.all("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tupa_cache_v1'").length
    ) {
      db.run('DELETE FROM tupa_cache_v1 WHERE scope=?', JSON.stringify(scope));
    }
    await cleanup(scope);
    db.run(
      "UPDATE tupa_replica_access_v1 SET state='locked' WHERE scope=? AND generation=? AND state='cleanup'",
      key,
      generation,
    );
    const row = lockRow(db, key);
    if (row?.generation !== generation || row.state !== 'locked') throw Error('revocation_changed');
  } catch {
    throw Error('cleanup_incomplete');
  }
}

/** Verify current account or guest identity AND zone access online. Reopen
 * explicitly afterwards. Never replay edits or restart jobs from this call. */
export async function restoreReplicaAccess(
  db: OfflineSQLite,
  input: ReplicaScope,
  client: TupaClient,
  decision: { confirm: true },
) {
  const scope = canonicalScope(input);
  const key = scopeKey(scope);
  db.exec(lockSchema);
  const row = lockRow(db, key);
  if (!row || !storageAllowed(row, 'release', undefined, decision?.confirm === true))
    throw Error('restore_unavailable');
  const generation = uuid7();
  const credentials = client.credentials;
  const token = credentials.accessToken;
  const page = await client.syncProvider(scope).pull(0, 1);
  if (
    page.zoneId !== scope.zoneId ||
    client.credentials !== credentials ||
    credentials.accessToken !== token
  )
    throw Error('scope_changed');
  if (!storageAllowed(lockRow(db, key), 'release', String(row.generation), true))
    throw Error('restore_unavailable');
  db.run(
    `UPDATE tupa_replica_access_v1 SET generation=?,state='active'
    WHERE scope=? AND generation=? AND state='locked'`,
    generation,
    key,
    String(row.generation),
  );
  if (lockRow(db, key)?.generation !== generation) throw Error('restore_unavailable');
}
