import { core } from './generated/core';
import { uuid } from '@tupa/schemas';
import type { OfflineSQLite, ReplicaScope } from './offline';

export const lockSchema = `
CREATE TABLE IF NOT EXISTS tupa_replica_access_v1 (
  scope TEXT PRIMARY KEY, generation TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('active','cleanup','locked'))
);`;

export function canonicalScope(scope: ReplicaScope): ReplicaScope {
  const origin = new URL(scope.origin);
  if (
    !['http:', 'https:'].includes(origin.protocol) ||
    origin.username ||
    origin.password ||
    origin.search ||
    origin.hash ||
    origin.pathname !== '/' ||
    typeof scope.accountId !== 'string' ||
    !scope.accountId ||
    scope.accountId.length > 256 ||
    (scope.grantId !== undefined && (typeof scope.grantId !== 'string' || !scope.grantId))
  )
    throw Error('invalid_scope');
  return {
    origin: origin.origin,
    accountId: scope.accountId,
    zoneId: uuid.parse(scope.zoneId),
    ...(scope.grantId !== undefined && { grantId: scope.grantId }),
  };
}

export function scopeKey(scope: ReplicaScope) {
  const { origin, accountId, zoneId, grantId } = canonicalScope(scope);
  return JSON.stringify([origin, accountId, zoneId, grantId ?? null]);
}

export function lockRow(db: OfflineSQLite, key: string) {
  return db.all('SELECT state,generation FROM tupa_replica_access_v1 WHERE scope=?', key)[0];
}

// Match the same storage transitions as the two native drivers. The Web
// generation is an opaque token, so only the comparison goes through Wasm.
export function storageAllowed(
  row: ReturnType<typeof lockRow>,
  action: 'read' | 'write' | 'revoke' | 'release',
  expected?: string,
  approved = false,
) {
  const state = !row
    ? -1
    : row.state === 'active'
      ? 0
      : row.state === 'locked'
        ? 1
        : row.state === 'cleanup'
          ? 3
          : 2;
  const current = expected === undefined || expected === (row ? row.generation : '');
  return (
    core().tupa_storage(
      { read: 4, write: 0, revoke: 2, release: 3 }[action],
      state,
      Number(current),
      Number(approved),
    ) !== 0
  );
}

// A handle opened before revocation remains invalid even after renewed access.
export function activeGeneration(
  db: OfflineSQLite,
  key: string,
  expected?: string,
  writing = false,
) {
  const row = lockRow(db, key);
  if (!storageAllowed(row, writing ? 'write' : 'read', expected)) throw Error('replica_locked');
  return row ? String(row.generation) : '';
}
