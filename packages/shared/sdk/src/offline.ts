import { core } from './generated/core';
import { revision } from './generated/revision';
import { selectedRecord } from '@tupa/schemas/app-projections';
import { activeGeneration, lockSchema, scopeKey } from './access-lock';
import { invalidAppFields, type AppDeclarationInput } from '@tupa/schemas/apps';
import { uuid7 } from './uuid';
import { validateCorrection, rejection, type CorrectionPreview } from './offline-correction';
export type { CorrectionPreview } from './offline-correction';
export { previewEventTimeline, type EventSelection } from './event-timeline';
import { linkedFact } from '@tupa/schemas/selected';
import { isFinancial } from '@tupa/schemas/finance';
import {
  mutation,
  recordEnvelope,
  validate,
  type CloudRecord,
  type Mutation,
  type Payload,
} from '@tupa/schemas';
import { assetHash } from './assets';
import { assetManifest, type AssetFile } from './asset-manifest';
import type { SyncProvider } from './index';

type Bind = string | number | Uint8Array;
type Row = Record<string, unknown>;

/** Run all statements on the same SQLite connection. No network calls inside transactions. */
export interface OfflineSQLite {
  exec(sql: string): void;
  run(sql: string, ...params: Bind[]): void;
  all(sql: string, ...params: Bind[]): Row[];
}

/** Accepts node:sqlite DatabaseSync without importing Node into other runtimes. */
export function sqliteDriver(db: {
  exec(sql: string): void;
  prepare(sql: string): { run(...args: Bind[]): unknown; all(...args: Bind[]): Row[] };
}): OfflineSQLite {
  return {
    exec: (sql) => db.exec(sql),
    run: (sql, ...params) => {
      db.prepare(sql).run(...params);
    },
    all: (sql, ...params) => db.prepare(sql).all(...params),
  };
}

export interface LargeAssetProvider extends SyncProvider {
  uploadLarge?(file: AssetFile, check: () => void): Promise<void>;
}

export interface ReplicaScope {
  origin: string;
  accountId: string;
  zoneId: string;
  grantId?: string;
}

const schema = `
${lockSchema}
CREATE TABLE IF NOT EXISTS tupa_replica_v1 (
  scope TEXT PRIMARY KEY, device TEXT NOT NULL, clock TEXT NOT NULL DEFAULT '', cursor INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS tupa_checkpoint_v1 (
  scope TEXT PRIMARY KEY, cursor INTEGER NOT NULL, mark TEXT NOT NULL
);
-- A personal app has its own database. Keep its committed cursor through a type expansion.
CREATE TABLE IF NOT EXISTS tupa_selection_v1 (
  scope TEXT PRIMARY KEY, types TEXT NOT NULL, writable TEXT NOT NULL, added TEXT NOT NULL, scan INTEGER
);
CREATE TABLE IF NOT EXISTS tupa_sync_health_v1 (
  scope TEXT PRIMARY KEY, success INTEGER, failure INTEGER, action TEXT, problem TEXT
);
CREATE TABLE IF NOT EXISTS tupa_new_zones_v1 (
  scope TEXT PRIMARY KEY, name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tupa_docs_v1 (
  scope TEXT NOT NULL, id TEXT NOT NULL, base TEXT, view TEXT NOT NULL, type TEXT NOT NULL, deleted INTEGER NOT NULL,
  PRIMARY KEY(scope,id)
);
CREATE INDEX IF NOT EXISTS tupa_docs_by_type ON tupa_docs_v1(scope,type,deleted,id);
CREATE TABLE IF NOT EXISTS tupa_rejected_v1 (
 scope TEXT NOT NULL, op TEXT NOT NULL, reason TEXT NOT NULL, PRIMARY KEY(scope,op)
);
CREATE TABLE IF NOT EXISTS tupa_corrections_v1 (
 scope TEXT NOT NULL, id TEXT NOT NULL, op TEXT NOT NULL, reason TEXT NOT NULL, original TEXT NOT NULL, PRIMARY KEY(scope,op)
);
CREATE TABLE IF NOT EXISTS tupa_paused_v1 (
  scope TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY(scope,id)
);
CREATE TABLE IF NOT EXISTS tupa_outbox_v1 (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL, id TEXT NOT NULL, op TEXT NOT NULL UNIQUE, data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tupa_pending_files_v1 (
  scope TEXT NOT NULL, op TEXT NOT NULL, hash TEXT NOT NULL, body BLOB NOT NULL,
  PRIMARY KEY(scope,op)
);
CREATE TABLE IF NOT EXISTS tupa_pending_large_files_v1 (
  scope TEXT NOT NULL, op TEXT NOT NULL, manifest TEXT NOT NULL, generation INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(scope,op)
);
CREATE TRIGGER IF NOT EXISTS tupa_release_large_file_v1 AFTER DELETE ON tupa_outbox_v1
BEGIN
  DELETE FROM tupa_pending_large_files_v1 WHERE scope=OLD.scope AND op=OLD.op;
END;
CREATE INDEX IF NOT EXISTS tupa_files_by_hash ON tupa_pending_files_v1(scope,hash);
CREATE TRIGGER IF NOT EXISTS tupa_release_rejection_v1 AFTER DELETE ON tupa_outbox_v1
BEGIN
  DELETE FROM tupa_rejected_v1 WHERE scope=OLD.scope AND op=OLD.op;
END;
CREATE TRIGGER IF NOT EXISTS tupa_release_file_v1 AFTER DELETE ON tupa_outbox_v1
BEGIN
  DELETE FROM tupa_pending_files_v1 WHERE scope=OLD.scope AND op=OLD.op;
END;
CREATE INDEX IF NOT EXISTS tupa_queue ON tupa_outbox_v1(scope,seq);
CREATE INDEX IF NOT EXISTS tupa_queue_by_doc ON tupa_outbox_v1(scope,id,seq);
`;

function tick(previous: string, device: string) {
  const next = BigInt.asUintN(
    64,
    core().tupa_tick(
      BigInt(previous.slice(0, 13)),
      Number(previous.slice(14, 20)),
      BigInt(Date.now()),
    ),
  );
  return [next >> 20n, String(next & 0xfffffn).padStart(6, '0'), device].join('-');
}

type Edit = ReturnType<typeof mutation.parse> & { clock: string };
function queued(row: Row): Edit {
  const change = mutation.parse(JSON.parse(String(row.data)));
  if (!change.clock) throw Error('missing_clock');
  return { ...change, clock: change.clock };
}

// Keep clock strings in the host. Send up to fifteen comparisons in one call.
// Review needs the names, settlement only needs the combined evidence.
function fieldEvidence(
  keys: string[],
  local: string | CloudRecord['clocks'],
  confirmed: CloudRecord | undefined,
  lost?: (key: string) => void,
) {
  let evidence = 0;
  for (let start = 0; start < keys.length; start += 15) {
    const count = Math.min(15, keys.length - start);
    let orders = 0;
    for (let i = 0; i < count; i++) {
      const key = keys[start + i]!;
      const remote = confirmed?.clocks[key] ?? '';
      const clock = typeof local === 'string' ? local : local[key]!;
      orders |= (remote < clock ? 0 : remote === clock ? 1 : 2) << (2 * i);
    }
    const result = core().tupa_fields(orders, count);
    if (result < 0) throw Error('invalid_field_order');
    evidence |= result;
    if (lost) {
      for (let i = 0; i < count; i++) if (result & (1 << i)) lost(keys[start + i]!);
    }
  }
  return evidence;
}

function fieldConflicts(local: CloudRecord, confirmed: CloudRecord | undefined) {
  const superseded: string[] = [];
  let deletionSuperseded = false;
  // Projection starts from the confirmed clocks. Only touched keys can differ.
  const changed = Object.keys(local.clocks).filter(
    (key) => local.clocks[key] !== confirmed?.clocks[key],
  );
  fieldEvidence(changed, local.clocks, confirmed, (key) => {
    if (key === 'deleted') deletionSuperseded = true;
    else if (key.startsWith('p:')) superseded.push(key.slice(2));
  });
  return { superseded: superseded.sort(), deletionSuperseded };
}

function revisionConflict(
  edits: readonly Pick<Edit, 'clock' | 'expected'>[],
  confirmed: string | undefined,
) {
  const expected = edits[0]?.expected;
  return !!core().tupa_conflict(
    Number(expected !== undefined),
    Number(expected === confirmed),
    Number(edits.some((edit) => edit.clock === confirmed)),
  );
}

// Keep the user's intent visible until the server accepts it. The confirmed
// snapshot remains separate so a losing field can revert on acknowledgement.
function overlay(base: CloudRecord, change: Edit, account: string): CloudRecord {
  const plan = core().tupa_overlay(
    Number(base.deleted),
    change.deleted === undefined ? -1 : Number(change.deleted),
    change.clock < base.updatedAt ? -1 : Number(change.clock > base.updatedAt),
  );
  const result = {
    ...base,
    payload: { ...base.payload, ...change.patch },
    clocks: { ...base.clocks },
  };
  for (const key of change.unset) delete result.payload[key];
  for (const key of [...Object.keys(change.patch), ...change.unset])
    result.clocks['p:' + key] = change.clock;
  result.deleted = !!(plan & 1);
  if (plan & 2) result.clocks.deleted = change.clock;
  if (plan & 4) {
    result.updatedAt = change.clock;
    result.updatedBy = account;
  }
  return result;
}

function decode(value: unknown) {
  return recordEnvelope.parse(JSON.parse(String(value)));
}

type RecoveryReview = {
  local: CloudRecord;
  confirmed: CloudRecord | undefined;
  operations: string[];
  paused: boolean;
  superseded: string[];
  deletionSuperseded: boolean;
  revisionConflict: boolean;
};

const recoveryActions = [
  'sign_in',
  'check_access',
  'review_record',
  'check_storage',
  'check_file',
  'check_clock',
  'check_provider',
  'retry',
] as const;
type RecoveryAction = (typeof recoveryActions)[number];

const providerFailures = new Set([
  'invalid_directory',
  'invalid_feed',
  'invalid_receipt',
  'invalid_zone_receipt',
  'zone_mismatch',
  'unconfirmed_write',
  'history_changed',
  'asset_upload_unsupported',
]);

export function isProviderFailure(error: unknown) {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === 'string' && providerFailures.has(message);
}

function recoveryAction(error: unknown): RecoveryAction {
  const failure = error as { status?: number; message?: string } | null;
  if (failure?.status === 401 || failure?.message === 'session_changed') return 'sign_in';
  if (failure?.status === 403 || failure?.message === 'account_mismatch') return 'check_access';
  if (failure?.message === 'future_clock') return 'check_clock';
  if (failure?.status === 413) return 'check_storage';
  if (['asset_unavailable', 'asset_changed', 'asset_corrupt'].includes(failure?.message ?? ''))
    return 'check_file';
  if (isProviderFailure(error)) return 'check_provider';
  if ([400, 409, 422].includes(failure?.status ?? 0) && failure?.message !== 'retry_write')
    return 'review_record';
  return 'retry';
}

/** The largest page that the protocol has. A new device with thousands of records waits for each. */
const PAGE = 100;

export class OfflineReplica {
  private readonly scope: string;
  private readonly generation: string;
  private readonly zoneId: string;
  private readonly accountId: string;
  private readonly selected?: Set<string>;
  private readonly selectionKey?: string;
  private readonly writable?: Set<string>;
  private readonly writeKey?: string;
  private running: Promise<void> | undefined;
  private catchingUp = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private schedule: (() => void) | undefined;

  constructor(
    private readonly db: OfflineSQLite,
    scope: ReplicaScope,
    private readonly provider: LargeAssetProvider,
    private readonly types?: AppDeclarationInput['types'],
    /** Only for a dedicated app database. This local filter cannot grant server access. */
    projection?: { read: readonly string[]; write: readonly string[] },
  ) {
    this.scope = scopeKey(scope);
    this.zoneId = scope.zoneId;
    this.accountId = scope.accountId;
    this.provider = provider.syncProvider?.(scope) ?? provider;
    this.provider.assertScope?.(scope);
    db.exec(schema);
    this.generation = activeGeneration(db, this.scope);
    db.run('INSERT OR IGNORE INTO tupa_replica_v1(scope,device) VALUES(?,?)', this.scope, uuid7());
    if (projection) {
      this.selected = new Set(projection.read);
      this.writable = new Set(projection.write.filter((t) => this.selected!.has(t)));
      this.selectionKey = JSON.stringify([...this.selected].sort());
      this.writeKey = JSON.stringify([...this.writable].sort());
      this.configureSelection(this.selected, this.selectionKey, this.writeKey);
    }
  }

  private configureSelection(selected: Set<string>, key: string, writable: string) {
    this.atomic(() => {
      const [prior] = this.rows('SELECT * FROM tupa_selection_v1 WHERE scope=?');
      if (prior?.types === key) {
        if (prior.writable !== writable)
          this.db.run(
            'UPDATE tupa_selection_v1 SET writable=? WHERE scope=?',
            writable,
            this.scope,
          );
        return;
      }
      // Earlier builds retained all types. Only a previously filtered replica needs a backfill.
      const old = prior ? new Set<string>(JSON.parse(String(prior.types))) : undefined;
      const incomplete = new Set<string>(prior ? JSON.parse(String(prior.added)) : []);
      const cursor = BigInt(this.status().cursor);
      const added = [...selected].filter((type) =>
        core().tupa_backfill(
          cursor,
          old ? Number(old.has(type)) : -1,
          Number(incomplete.has(type)),
        ),
      );
      const scan = added.length > 0;
      this.db.run(
        `INSERT OR REPLACE INTO tupa_selection_v1(scope,types,writable,added,scan)
         VALUES(?,?,?,?,CASE WHEN ? THEN 0 ELSE NULL END)`,
        this.scope,
        key,
        writable,
        JSON.stringify(added),
        Number(scan),
      );
      // Keep pending operations, their bases and their files intact, even if no longer visible.
      this.db.run(
        `DELETE FROM tupa_docs_v1 WHERE scope=? AND type NOT IN (SELECT value FROM json_each(?))
         AND NOT EXISTS (SELECT 1 FROM tupa_outbox_v1 o WHERE o.scope=tupa_docs_v1.scope AND o.id=tupa_docs_v1.id)
         AND NOT EXISTS (SELECT 1 FROM tupa_corrections_v1 c WHERE c.scope=tupa_docs_v1.scope AND c.id=tupa_docs_v1.id)`,
        this.scope,
        key,
      );
    }, true);
  }

  /** The last full cursor still detects rollback while the scan catches up. */
  needsBackfill() {
    return (
      !!this.selected &&
      this.rows('SELECT 1 FROM tupa_selection_v1 WHERE scope=? AND scan IS NOT NULL').length !== 0
    );
  }

  private checkSelection() {
    const [row] = this.db.all(
      'SELECT types,writable FROM tupa_selection_v1 WHERE scope=?',
      this.scope,
    );
    if (row?.types !== this.selectionKey || row?.writable !== this.writeKey)
      throw Error('projection_changed');
  }

  private validateFields(type: string, payload: Payload, previous?: Payload) {
    const declared = !type.startsWith('tupa.') && this.types?.[type];
    if (declared && invalidAppFields(declared, payload, previous).length)
      throw Error('invalid_app_fields');
  }

  private checkAccess(writing = false) {
    activeGeneration(this.db, this.scope, this.generation, writing);
  }

  /** Verify the local identity without credentials or a network request. */
  assertScope(scope: ReplicaScope, storage?: OfflineSQLite) {
    if (storage && storage !== this.db) throw Error('storage_mismatch');
    if (
      this.scope !==
      JSON.stringify([
        new URL(scope.origin).origin,
        scope.accountId,
        scope.zoneId,
        scope.grantId ?? null,
      ])
    )
      throw Error('scope_mismatch');
  }

  /** Queue the first document and its new zone in a single local transaction. */
  static newZone(
    db: OfflineSQLite,
    account: Pick<ReplicaScope, 'origin' | 'accountId'>,
    provider: SyncProvider,
    label: string,
    initial: { type: string; payload: Payload },
    types?: AppDeclarationInput['types'],
  ) {
    const zoneId = uuid7();
    // The server requires a unique zone name. Display the original document title.
    const name = label.trim() + ' · ' + zoneId.slice(-10);
    if (!label.trim() || name.length > 96) throw Error('invalid_zone_label');
    const scope = { origin: account.origin, accountId: account.accountId, zoneId };
    const replica = new OfflineReplica(db, scope, provider, types);
    if (!replica.provider.ensureZone) throw Error('zone_creation_unsupported');
    const record = replica.enqueue(
      uuid7(),
      { type: initial.type, patch: initial.payload },
      { zoneName: name },
    );
    return { scope, replica, record };
  }

  /** Discover owner replicas even after a crash between creating the zone and pushing its records. */
  static localZones(db: OfflineSQLite, account: Pick<ReplicaScope, 'origin' | 'accountId'>) {
    db.exec(schema);
    return db
      .all(
        `SELECT json_extract(r.scope,'$[2]') AS zoneId, n.name FROM tupa_replica_v1 r
       LEFT JOIN tupa_new_zones_v1 n ON n.scope=r.scope
       WHERE json_extract(r.scope,'$[0]')=? AND json_extract(r.scope,'$[1]')=?
       AND json_extract(r.scope,'$[3]') IS NULL AND EXISTS(SELECT 1 FROM tupa_docs_v1 d WHERE d.scope=r.scope)
       AND NOT EXISTS(SELECT 1 FROM tupa_replica_access_v1 a WHERE a.scope=r.scope AND a.state!='active')
       ORDER BY zoneId`,
        new URL(account.origin).origin,
        account.accountId,
      )
      .map((row) => ({
        zoneId: String(row.zoneId),
        pendingName: typeof row.name === 'string' ? row.name : undefined,
      }));
  }

  private atomic<T>(work: () => T, configuring = false) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.checkAccess(true);
      if (!configuring) this.checkSelection();
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // SQLite can already have rolled back the transaction on SQLITE_FULL.
      }
      throw error;
    }
  }

  private rows(sql: string, ...args: Bind[]) {
    this.checkAccess();
    return this.db.all(sql, this.scope, ...args);
  }

  checkpoint(cursor: number) {
    const [row] = this.rows(
      'SELECT mark FROM tupa_checkpoint_v1 WHERE scope=? AND cursor=?',
      cursor,
    );
    return row ? String(row.mark) : undefined;
  }

  status() {
    const [row] =
      this.rows(`SELECT cursor, (SELECT count(*) FROM tupa_outbox_v1 o WHERE o.scope=r.scope) AS pending
       FROM tupa_replica_v1 r WHERE scope=?`);
    return { cursor: Number(row!.cursor), pending: Number(row!.pending) };
  }

  get(id: string) {
    this.checkSelection();
    const [row] = this.rows('SELECT type,view FROM tupa_docs_v1 WHERE scope=? AND id=?', id);
    return row && (!this.selected || this.selected.has(String(row.type)))
      ? decode(row.view)
      : undefined;
  }

  list({ type, after = '', limit = 50 }: { type?: string; after?: string; limit?: number } = {}) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw Error('invalid_limit');
    this.checkSelection();
    return this.rows(
      'SELECT view FROM tupa_docs_v1 WHERE scope=? AND deleted=0 AND id>?' +
        (type ? ' AND type=?' : '') +
        (this.selectionKey ? ' AND type IN (SELECT value FROM json_each(?))' : '') +
        ' ORDER BY id LIMIT ?',
      after,
      ...(type ? [type] : []),
      ...(this.selectionKey ? [this.selectionKey] : []),
      limit,
    ).map((r) => decode(r.view));
  }

  pending(): Mutation[] {
    return this.rows('SELECT data FROM tupa_outbox_v1 WHERE scope=? ORDER BY seq').map(queued);
  }

  /** Coarse operational counters only. No identifiers, payloads or error text. */
  diagnostics(context?: { scope: ReplicaScope; storage: OfflineSQLite }) {
    if (context) this.assertScope(context.scope, context.storage);
    const [row] = this.rows(`SELECT
       (SELECT count(*) FROM tupa_paused_v1 WHERE scope=r.scope) AS paused,
       (SELECT count(*) FROM tupa_pending_large_files_v1 WHERE scope=r.scope) AS files,
       (SELECT count(*) FROM tupa_pending_files_v1 WHERE scope=r.scope) AS small,
       (SELECT count(DISTINCT id) FROM tupa_outbox_v1 WHERE scope=r.scope) AS records,
       (SELECT CASE WHEN json_valid(data) THEN substr(json_extract(data,'$.clock'),1,13) END
        FROM tupa_outbox_v1 WHERE scope=r.scope ORDER BY seq LIMIT 1) AS oldest,
       h.success,h.failure,h.action FROM tupa_replica_v1 r
       LEFT JOIN tupa_sync_health_v1 h ON r.scope=h.scope WHERE r.scope=?`);
    const age = row?.oldest ? Date.now() - Number(row.oldest) : 0;
    return {
      ...this.status(),
      active: !!this.running,
      pendingRecords: Number(row!.records),
      pendingFiles: Number(row!.files) + Number(row!.small),
      pausedRecords: Number(row!.paused),
      oldestPendingMs: Number.isFinite(age) ? Math.max(age, 0) : 0,
      lastSyncMs: row?.success == null ? null : Number(row.success),
      lastFailureMs: row?.failure == null ? null : Number(row.failure),
      action: recoveryActions.find((value) => value === row?.action) ?? null,
    };
  }

  /** Enumerate affected records without materializing an entire backlog of mutations. */
  recoveryPage({ after = '', limit = 30 }: { after?: string; limit?: number } = {}) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw Error('invalid_limit');
    const rows = this.rows(
      `SELECT o.id, count(*) AS pending, p.id AS paused,
      max(CASE WHEN h.problem=o.op THEN 1 ELSE 0 END) AS failed
      FROM tupa_outbox_v1 o
      LEFT JOIN tupa_paused_v1 p ON p.scope=o.scope AND p.id=o.id
      LEFT JOIN tupa_sync_health_v1 h ON h.scope=o.scope
      WHERE o.scope=? AND o.id>? GROUP BY o.id ORDER BY o.id LIMIT ?`,
      after,
      limit + 1,
    );
    const items = rows.slice(0, limit).map((r) => ({
      id: String(r.id),
      pending: Number(r.pending),
      paused: !!r.paused,
      failed: !!r.failed,
    }));
    return { items, ...(rows.length > limit ? { next: items.at(-1)!.id } : {}) };
  }

  /** Local operation IDs and status only, including edits hidden by a tombstone. */
  pendingReviews(after = '') {
    return this.atomic(() => {
      const page = this.recoveryPage({ after });
      const items = page.items.flatMap(({ id, paused, failed }) => {
        const record = this.get(id);
        if (!record || (this.writable && !this.writable.has(record.type))) return [];
        const edits = this.rows(
          `SELECT op,
            CASE WHEN json_valid(data) THEN json_extract(data,'$.expected') END AS expected,
            CASE WHEN json_valid(data) THEN json_extract(data,'$.clock') END AS clock
           FROM tupa_outbox_v1 WHERE scope=? AND id=? ORDER BY seq`,
          id,
        ).map((row) => ({
          op: String(row.op),
          clock: String(row.clock),
          expected: typeof row.expected === 'string' ? row.expected : undefined,
        }));
        const confirmed = this.confirmed(id);
        const fields = fieldConflicts(record, confirmed);
        return [
          {
            id,
            paused,
            failed,
            supersededFields: fields.superseded.length,
            deletionSuperseded: fields.deletionSuperseded,
            operations: edits.map((edit) => edit.op),
            revisionConflict: revisionConflict(edits, confirmed?.updatedAt),
          },
        ];
      });
      return { ...page, items };
    });
  }

  /** A private copy of local changes. No confirmed snapshot, paths, tokens or attachment bytes. */
  recoverPending(id: string, operations: readonly string[], action: 'export' | 'pause' | 'retry') {
    return this.atomic(() => {
      const record = this.get(id);
      const edits = this.rows(
        'SELECT data FROM tupa_outbox_v1 WHERE scope=? AND id=? ORDER BY seq',
        id,
      ).map(queued);
      const same =
        edits.length > 0 &&
        edits.length === operations.length &&
        edits.every((edit, i) => edit.id === id && edit.op === operations[i]);
      const writable = !!record && (!this.writable || this.writable.has(record.type));
      const decision = core().tupa_recovery(
        ['export', 'pause', 'retry'].indexOf(action),
        Number(writable),
        Number(same),
        Number(!!this.running),
      );
      switch (decision) {
        case 1:
          return JSON.stringify({
            version: 1,
            operations: edits.map(({ op, id, type, clock, patch, unset, deleted }) => ({
              op,
              id,
              type,
              clock,
              patch,
              unset,
              deleted,
            })),
          });
        case 2:
          this.db.run('INSERT OR IGNORE INTO tupa_paused_v1(scope,id) VALUES(?,?)', this.scope, id);
          return;
        case 3:
          this.db.run('DELETE FROM tupa_paused_v1 WHERE scope=? AND id=?', this.scope, id);
          return;
        default:
          throw Error('review_changed');
      }
    });
  }

  private inspect(id: string): RecoveryReview {
    const edits = this.rows(
      'SELECT data FROM tupa_outbox_v1 WHERE scope=? AND id=? ORDER BY seq',
      id,
    ).map(queued);
    const local = this.get(id);
    if (!local || !edits.length) throw Error('review_changed');
    const confirmed = this.confirmed(id);
    return {
      local,
      confirmed,
      operations: edits.map((e) => e.op),
      paused: !!this.rows('SELECT 1 FROM tupa_paused_v1 WHERE scope=? AND id=?', id).length,
      ...fieldConflicts(local, confirmed),
      revisionConflict: revisionConflict(edits, confirmed?.updatedAt),
    };
  }

  /** Sensitive review data. Only present locally to the authorized user. */
  reviewPending(id: string) {
    return this.atomic(() => this.inspect(id));
  }

  /** Reassert only selected superseded payload fields. Keep all original operations. */
  reassert(review: RecoveryReview, fields: readonly string[]) {
    if (this.running) throw Error('sync_in_progress');
    if (
      !fields.length ||
      new Set(fields).size !== fields.length ||
      fields.some((field) => field === 'assetId' || !review.superseded.includes(field))
    )
      throw Error('invalid_review_fields');
    const { local, confirmed } = review;
    if (
      !confirmed ||
      confirmed.deleted ||
      local.deleted ||
      linkedFact(local.type) ||
      isFinancial(local.type)
    )
      throw Error('replacement_unsupported');
    const values = fields.filter((field) => Object.hasOwn(local.payload, field));
    return this.enqueue(
      local.id,
      {
        patch: Object.fromEntries(values.map((field) => [field, local.payload[field]!])),
        unset: fields.filter((field) => !Object.hasOwn(local.payload, field)),
      },
      { reassert: review },
    );
  }

  private checkReview(id: string, reviewedOps: readonly string[]) {
    const pending = this.rows(
      'SELECT op FROM tupa_outbox_v1 WHERE scope=? AND id=? ORDER BY seq',
      id,
    );
    if (
      !pending.length ||
      pending.length !== reviewedOps.length ||
      pending.some((row, i) => row.op !== reviewedOps[i])
    )
      throw Error('review_changed');
  }

  /** Pause all edits to one record without changing operation IDs or the local view. */
  pauseRecord(id: string, reviewedOps: readonly string[]) {
    if (this.running) throw Error('sync_in_progress');
    this.atomic(() => {
      this.checkReview(id, reviewedOps);
      this.db.run('INSERT OR IGNORE INTO tupa_paused_v1(scope,id) VALUES(?,?)', this.scope, id);
    });
    this.schedule?.();
  }
  paused() {
    return this.rows('SELECT id FROM tupa_paused_v1 WHERE scope=? ORDER BY id').map((row) =>
      String(row.id),
    );
  }
  resumeRecord(id: string) {
    if (this.running) throw Error('sync_in_progress');
    this.checkAccess();
    this.db.run('DELETE FROM tupa_paused_v1 WHERE scope=? AND id=?', this.scope, id);
    this.schedule?.();
  }

  /** Last server snapshot, without the local overlay. Compare it with get() after a conflict. */
  confirmed(id: string) {
    this.checkSelection();
    const [row] = this.rows('SELECT type,base FROM tupa_docs_v1 WHERE scope=? AND id=?', id);
    return row?.base && (!this.selected || this.selected.has(String(row.type)))
      ? decode(row.base)
      : undefined;
  }

  private resetReviewed(id: string, revision: string, reviewedOps: readonly string[]) {
    const base = this.confirmed(id);
    if (!base || base.updatedAt !== revision) throw Error('review_changed');
    this.checkReview(id, reviewedOps);
    this.db.run('DELETE FROM tupa_paused_v1 WHERE scope=? AND id=?', this.scope, id);
    this.db.run('DELETE FROM tupa_outbox_v1 WHERE scope=? AND id=?', this.scope, id);
    this.project(base);
    return base;
  }

  /** Explicitly abandon only the exact set of local changes reviewed by the user.
   * Any change in the queue or server snapshot requires another review. */
  acceptConfirmed(id: string, revision: string, reviewedOps: readonly string[]) {
    if (this.running) throw Error('sync_in_progress');
    return this.atomic(() => this.resetReviewed(id, revision, reviewedOps));
  }

  /** Replace a reviewed conflict with one new edit, preserving the old queue if validation fails. */
  replaceReviewed(id: string, revision: string, reviewedOps: readonly string[], patch: Payload) {
    if (this.running) throw Error('sync_in_progress');
    if (!Object.keys(patch).length) throw Error('invalid_patch');
    return this.enqueue(id, { patch }, { review: { revision, reviewedOps } });
  }

  private readonly corrections = new WeakMap<CorrectionPreview, string>();

  private correction(id: string, proposed: Payload): CorrectionPreview {
    const review = this.inspect(id);
    const { local, operations, paused } = review;
    const op = operations[0]!;
    const [row] = this.rows('SELECT reason FROM tupa_rejected_v1 WHERE scope=? AND op=?', op);
    if (
      !row ||
      operations.length !== 1 ||
      local.deleted ||
      review.confirmed ||
      (local.type.startsWith('tupa.') && !isFinancial(local.type) && !linkedFact(local.type))
    )
      throw Error('correction_unavailable');
    this.validateFields(local.type, proposed);
    const requireRecord = (id: string, type: string) => {
      const record = this.get(id);
      if (
        !record ||
        record.deleted ||
        record.type !== type ||
        this.rows('SELECT 1 FROM tupa_outbox_v1 WHERE scope=? AND id=?', id).length
      )
        throw Error('unconfirmed_dependency');
      return record;
    };
    const ledger = (purchaseId: string) => {
      const bill = requireRecord(purchaseId, 'tupa.purchase');
      const rows = this.rows(
        `SELECT id,type FROM tupa_docs_v1 WHERE scope=? AND id!=? AND (
        (type='tupa.repayment' AND json_extract(view,'$.payload.repayment.purchaseId')=?) OR
        (type='tupa.repaymentReversal' AND json_extract(view,'$.payload.reversal.purchaseId')=?)) ORDER BY id`,
        id,
        purchaseId,
        purchaseId,
      );
      return [bill, ...rows.map((r) => requireRecord(String(r.id), String(r.type)))];
    };
    return {
      local,
      op,
      reason: String(row.reason),
      proposed,
      paused,
      ...validateCorrection(local, proposed, requireRecord, ledger),
    };
  }

  /** Only definitively rejected, unconfirmed, single-operation creations qualify. */
  previewCorrection(id: string, replacement: Payload) {
    if (this.running) throw Error('sync_in_progress');
    const plan = this.atomic(() => this.correction(id, JSON.parse(JSON.stringify(replacement))));
    this.corrections.set(plan, JSON.stringify(plan));
    return plan;
  }

  correctRejected(
    plan: CorrectionPreview,
    approval: { confirm: true; op: string; releaseSelection?: true },
  ) {
    if (this.running) throw Error('sync_in_progress');
    const saved = this.corrections.get(plan);
    if (!saved || JSON.stringify(plan) !== saved) throw Error('review_changed');
    if (
      approval?.confirm !== true ||
      approval.op !== plan.op ||
      (plan.selected && approval.releaseSelection !== true)
    )
      throw Error('confirmation_required');
    const { local, proposed } = JSON.parse(saved) as CorrectionPreview;
    return this.enqueue(
      local.id,
      { type: local.type, patch: proposed, ...(local.source ? { source: local.source } : {}) },
      { correction: saved },
    );
  }

  correctedEdits(id: string) {
    return this.rows(
      'SELECT reason,original AS data FROM tupa_corrections_v1 WHERE scope=? AND id=? ORDER BY rowid',
      id,
    ).map((row) => ({ reason: String(row.reason), original: queued(row) }));
  }

  /** Local idempotency index. Tombstones still reserve their original source. */
  derivedId(type: string, source: string) {
    const [row, duplicate] = this.rows(
      "SELECT id FROM tupa_docs_v1 WHERE scope=? AND type=? AND json_extract(view,'$.source')=? LIMIT 2",
      type,
      source,
    );
    if (duplicate) throw Error('ambiguous_automation_output');
    return row ? String(row.id) : undefined;
  }

  /** Bind a new derived record to the full reviewed local snapshot and current authorization. */
  createDerivedOnce(
    reviewed: CloudRecord,
    output: {
      type: 'tupa.task' | 'tupa.reminder' | 'tupa.projectionNote';
      payload: Payload;
      source: string;
    },
    check: () => void,
  ) {
    const id = uuid7();
    const result = this.enqueue(
      id,
      { type: output.type, patch: output.payload, source: output.source },
      { derived: { reviewed, check } },
    );
    return { id: result.id, created: result.id === id };
  }

  /** A projection has no source record in this replica. Verify the live view
   * and authorization inside the transaction that reserves the opaque source. */
  createProjectedTaskOnce(title: string, source: string, check: () => void) {
    if (!/^projection-task:v1:[a-f0-9]{64}$/.test(source)) throw Error('invalid_projection_source');
    const id = uuid7();
    const result = this.enqueue(
      id,
      { type: 'tupa.task', patch: { title }, source },
      { derived: { projectedTask: true, check } },
    );
    return { id: result.id, created: result.id === id };
  }

  create(type: string, payload: Payload, source?: string) {
    return this.enqueue(uuid7(), {
      type,
      patch: payload,
      ...(source === undefined ? {} : { source }),
    });
  }

  async createWithAsset(type: string, payload: Payload, bytes: ArrayBuffer, source?: string) {
    if (!this.provider.upload) throw Error('asset_upload_unsupported');
    if (bytes.byteLength > 32 * 1024 * 1024) throw Error('asset_too_large');
    const body = bytes.slice(0);
    const patch = { ...payload };
    const assetId = await assetHash(body);
    if (patch.assetId !== undefined && patch.assetId !== assetId) throw Error('hash_mismatch');
    return this.enqueue(
      uuid7(),
      {
        type,
        patch: { ...patch, assetId },
        ...(source === undefined ? {} : { source }),
      },
      { file: { hash: assetId, body: new Uint8Array(body) } },
    );
  }

  /** The file must already be durable. Only its verified manifest enters SQLite. */
  createWithLargeAsset(type: string, payload: Payload, file: AssetFile, source?: string) {
    if (!this.provider.uploadLarge) throw Error('asset_upload_unsupported');
    const manifest = assetManifest(file);
    if (payload.assetId !== undefined && payload.assetId !== manifest.hash)
      throw Error('hash_mismatch');
    return this.enqueue(
      uuid7(),
      {
        type,
        patch: { ...payload, assetId: manifest.hash },
        ...(source === undefined ? {} : { source }),
      },
      { manifest },
    );
  }

  pendingLargeAssets() {
    return this.rows(
      `SELECT o.id,o.op,f.manifest,p.id AS paused FROM tupa_pending_large_files_v1 f
      JOIN tupa_outbox_v1 o ON o.scope=f.scope AND o.op=f.op
      LEFT JOIN tupa_paused_v1 p ON p.scope=o.scope AND p.id=o.id
      WHERE f.scope=? ORDER BY o.seq`,
    ).map((row) => {
      const { ref, size, hash } = assetManifest(JSON.parse(String(row.manifest)));
      return { id: String(row.id), op: String(row.op), paused: !!row.paused, ref, size, hash };
    });
  }

  /** Update the local reference only. The original hashes and operation stay pinned. */
  relinkLargeAsset(op: string, previousRef: string, nextRef: string) {
    if (this.running) throw Error('sync_in_progress');
    this.atomic(() => {
      const [row] = this.rows(
        'SELECT manifest FROM tupa_pending_large_files_v1 WHERE scope=? AND op=?',
        op,
      );
      if (!row) throw Error('review_changed');
      const file = assetManifest(JSON.parse(String(row.manifest)));
      if (file.ref !== previousRef) throw Error('review_changed');
      this.db.run(
        'UPDATE tupa_pending_large_files_v1 SET manifest=?,generation=generation+1 WHERE scope=? AND op=?',
        JSON.stringify(assetManifest({ ...file, ref: nextRef })),
        this.scope,
        op,
      );
    });
    this.schedule?.();
  }

  pendingAsset(hash: string) {
    const [row] = this.rows(
      'SELECT body FROM tupa_pending_files_v1 WHERE scope=? AND hash=? LIMIT 1',
      hash,
    );
    return row ? new Uint8Array(row.body as Uint8Array).buffer : undefined;
  }

  update(id: string, patch: Payload, unset: string[] = []) {
    return this.enqueue(id, { patch, unset });
  }

  /** An update that names a new file. The file is uploaded before the record. */
  async updateWithAsset(id: string, patch: Payload, bytes: ArrayBuffer, unset: string[] = []) {
    if (!this.provider.upload) throw Error('asset_upload_unsupported');
    if (bytes.byteLength > 32 * 1024 * 1024) throw Error('asset_too_large');
    const body = bytes.slice(0);
    const assetId = await assetHash(body);
    return this.enqueue(
      id,
      { patch: { ...patch, assetId }, unset: unset.filter((key) => key !== 'assetId') },
      { file: { hash: assetId, body: new Uint8Array(body) } },
    );
  }

  delete(id: string) {
    return this.enqueue(id, { deleted: true });
  }
  restore(id: string) {
    return this.enqueue(id, { deleted: false });
  }

  private enqueue(
    id: string,
    fields: Omit<Mutation, 'id' | 'op' | 'clock'>,
    {
      file,
      manifest,
      derived,
      correction,
      reassert,
      zoneName,
      review,
    }: {
      file?: { hash: string; body: Uint8Array };
      manifest?: AssetFile;
      correction?: string;
      derived?:
        | { reviewed: CloudRecord; check: () => void }
        | { projectedTask: true; check: () => void };
      reassert?: RecoveryReview;
      zoneName?: string;
      review?: { revision: string; reviewedOps: readonly string[] };
    } = {},
  ) {
    const doc = this.atomic(() => {
      if (correction) {
        const next = this.correction(id, fields.patch!);
        if (correction !== JSON.stringify(next)) throw Error('review_changed');
        this.db.run(
          `INSERT INTO tupa_corrections_v1(scope,id,op,reason,original)
          SELECT scope,id,op,?,data FROM tupa_outbox_v1 WHERE scope=? AND op=?`,
          next.reason,
          this.scope,
          next.op,
        );
        this.db.run('DELETE FROM tupa_outbox_v1 WHERE scope=? AND op=?', this.scope, next.op);
      }
      if (derived) {
        derived.check();
        if ('reviewed' in derived) {
          const input = this.get(derived.reviewed.id);
          if (!input || input.deleted || JSON.stringify(input) !== JSON.stringify(derived.reviewed))
            throw Error('review_changed');
        }
        const existing = this.derivedId(fields.type!, fields.source!);
        if (existing) return this.get(existing)!;
      }
      // A later low-clock field can change a record without advancing updatedAt.
      if (reassert && JSON.stringify(this.inspect(id)) !== JSON.stringify(reassert))
        throw Error('review_changed');
      if (review) {
        const base = this.resetReviewed(id, review.revision, review.reviewedOps);
        if (
          base.deleted ||
          (base.type.startsWith('tupa.') && base.type !== 'tupa.purchase' && !linkedFact(base.type))
        )
          throw Error('replacement_unsupported');
      }
      const [state] = this.rows('SELECT clock,device FROM tupa_replica_v1 WHERE scope=?');
      const clock = tick(String(state!.clock), String(state!.device));
      const change = { ...mutation.parse({ ...fields, id, op: uuid7(), clock }), clock };
      if (
        !core().tupa_patch(
          Object.keys(change.patch).length,
          change.unset.length,
          Number(change.unset.some((k) => Object.hasOwn(change.patch, k))),
        ) ||
        change.unset.some((k) => Object.hasOwn(Object.prototype, k) || k === 'prototype')
      )
        throw Error('invalid_patch');
      const current = correction ? undefined : this.get(id);
      if (current) {
        const selected = selectedRecord(current.type, current.payload, change.patch);
        const guard = revision(current.type, selected);
        if (guard === 2) throw Error('immutable_repayment');
        if (guard === 1) change.expected = current.updatedAt;
      }
      if (!current && !change.type) throw Error('record_not_found');
      const base: CloudRecord = current ?? {
        id,
        zoneId: this.zoneId,
        type: change.type!,
        schemaVersion: 1,
        deleted: false,
        createdAt: new Date().toISOString(),
        updatedAt: clock,
        updatedBy: this.accountId,
        payload: {},
        clocks: {},
        ...(change.source ? { source: change.source } : {}),
      };
      const view = overlay(base, change, this.accountId);
      validate(view.type, view.payload);
      if (this.writable && !this.writable.has(view.type)) throw Error('not_writable');
      this.validateFields(view.type, view.payload, current?.payload);
      const value = JSON.stringify(view);
      if (new TextEncoder().encode(value).length > 128 * 1024) throw Error('record_too_large');
      this.db.run('UPDATE tupa_replica_v1 SET clock=? WHERE scope=?', clock, this.scope);
      this.db.run(
        'INSERT INTO tupa_outbox_v1(scope,id,op,data) VALUES(?,?,?,?)',
        this.scope,
        id,
        change.op,
        JSON.stringify(change),
      );
      if (zoneName)
        this.db.run('INSERT INTO tupa_new_zones_v1(scope,name) VALUES(?,?)', this.scope, zoneName);
      if (manifest)
        this.db.run(
          'INSERT INTO tupa_pending_large_files_v1(scope,op,manifest) VALUES(?,?,?)',
          this.scope,
          change.op,
          JSON.stringify(manifest),
        );
      if (file)
        this.db.run(
          'INSERT INTO tupa_pending_files_v1(scope,op,hash,body) VALUES(?,?,?,?)',
          this.scope,
          change.op,
          file.hash,
          file.body,
        );
      this.db.run(
        `INSERT INTO tupa_docs_v1(scope,id,view,type,deleted) VALUES(?,?,?,?,?)
        ON CONFLICT(scope,id) DO UPDATE SET view=excluded.view,deleted=excluded.deleted`,
        this.scope,
        id,
        value,
        view.type,
        Number(view.deleted),
      );
      return view;
    });
    this.schedule?.();
    return doc;
  }

  private project(base: CloudRecord) {
    const edits = this.rows(
      'SELECT data FROM tupa_outbox_v1 WHERE scope=? AND id=? ORDER BY seq',
      base.id,
    );
    const view = edits
      .map(queued)
      .reduce((current, edit) => overlay(current, edit, this.accountId), base);
    this.db.run(
      `INSERT INTO tupa_docs_v1(scope,id,base,view,type,deleted) VALUES(?,?,?,?,?,?)
      ON CONFLICT(scope,id) DO UPDATE SET base=excluded.base,view=excluded.view,type=excluded.type,deleted=excluded.deleted`,
      this.scope,
      base.id,
      JSON.stringify(base),
      JSON.stringify(view),
      base.type,
      Number(view.deleted),
    );
  }

  /** Applies what the server has after the cursor, one page after the other. */
  private async pull(maxPages = Number.MAX_SAFE_INTEGER) {
    for (let pageNumber = 0; pageNumber < maxPages; pageNumber++) {
      const watermark = this.status().cursor;
      const saved = this.selected
        ? this.rows('SELECT types,writable,scan,added FROM tupa_selection_v1 WHERE scope=?')[0]
        : undefined;
      if (saved?.types !== this.selectionKey || saved?.writable !== this.writeKey)
        throw Error('projection_changed');
      const cursor = Number(saved?.scan ?? watermark);
      const added =
        saved?.scan == null ? undefined : new Set<string>(JSON.parse(String(saved.added)));
      const mark = this.checkpoint(watermark);
      const page = await this.provider.pull(cursor, PAGE, mark ? watermark + '.' + mark : '1');
      if (page.zoneId !== this.zoneId) throw Error('zone_mismatch');
      if (
        typeof page.hasMore !== 'boolean' ||
        !Array.isArray(page.items) ||
        page.items.length > PAGE ||
        !Number.isSafeInteger(page.cursor)
      )
        throw Error('invalid_feed');
      this.atomic(() => {
        const [state] = this.rows('SELECT clock,cursor FROM tupa_replica_v1 WHERE scope=?');
        if (
          state!.cursor !== watermark ||
          (this.selected &&
            this.rows('SELECT scan FROM tupa_selection_v1 WHERE scope=?')[0]?.scan !== saved?.scan)
        )
          throw Error('concurrent_sync');
        let clock = String(state!.clock),
          seq = cursor;
        for (const item of page.items) {
          if (!Number.isSafeInteger(item.seq)) throw Error('invalid_feed');
          const base = recordEnvelope.parse(item.record);
          if (base.zoneId !== this.zoneId) throw Error('zone_mismatch');
          const action = core().tupa_entry(
            BigInt(seq),
            BigInt(item.seq),
            BigInt(watermark),
            Number(Object.values(base.clocks).every((value) => value <= base.updatedAt)),
            Number(!this.selected || this.selected.has(base.type)),
            Number(added?.has(base.type) ?? false),
          );
          if (action < 0) throw Error('invalid_feed');
          if (action === 1) this.project(base);
          if (base.updatedAt > clock) clock = base.updatedAt;
          seq = item.seq;
        }
        if (
          !core().tupa_page(
            BigInt(seq),
            BigInt(page.cursor),
            BigInt(watermark),
            page.items.length,
            PAGE,
            Number(page.hasMore),
          )
        )
          throw Error('invalid_feed');
        const next = page.checkpoint;
        if (next != null && (typeof next !== 'string' || !/^[0-9a-f]{32}$/.test(next)))
          throw Error('invalid_feed');
        const action = core().tupa_checkpoint(
          BigInt(watermark),
          BigInt(seq),
          Number(!!mark),
          Number(!!next),
          Number(mark === next),
        );
        if (action < 0) throw Error('history_changed');
        if (action === 1 && next)
          this.db.run(
            'INSERT OR REPLACE INTO tupa_checkpoint_v1(scope,cursor,mark) VALUES(?,?,?)',
            this.scope,
            seq,
            next,
          );
        if (added) {
          if (seq >= watermark)
            this.db.run(
              "UPDATE tupa_selection_v1 SET scan=NULL,added='[]' WHERE scope=?",
              this.scope,
            );
          else this.db.run('UPDATE tupa_selection_v1 SET scan=? WHERE scope=?', seq, this.scope);
        }
        this.db.run(
          'UPDATE tupa_replica_v1 SET cursor=?,clock=? WHERE scope=?',
          Math.max(watermark, seq),
          clock,
          this.scope,
        );
      });
      if (!page.hasMore) return false;
    }
    return true;
  }

  /** Read a bounded number of pages without sending any local operations or files. */
  async catchUp(maxPages = 8) {
    if (!Number.isSafeInteger(maxPages) || maxPages < 1 || maxPages > 1000)
      throw Error('invalid_budget');
    if (this.running) throw Error('sync_in_progress');
    if (this.rows('SELECT 1 FROM tupa_new_zones_v1 WHERE scope=?').length)
      throw Error('zone_pending');
    this.catchingUp = true;
    let more = false;
    this.running = this.pull(maxPages)
      .then(
        (value) => {
          more = value;
        },
        (error) => {
          this.noteFailure(error);
          throw error;
        },
      )
      .finally(() => {
        this.running = undefined;
        this.catchingUp = false;
      });
    await this.running;
    return { more, ...this.status() };
  }

  private noteFailure(error: unknown) {
    try {
      this.checkAccess();
      const hint = (error as { failedOperation?: { op: string; id: string } } | null)
        ?.failedOperation;
      const op =
        hint &&
        typeof hint.op === 'string' &&
        typeof hint.id === 'string' &&
        this.rows('SELECT 1 FROM tupa_outbox_v1 WHERE scope=? AND id=? AND op=?', hint.id, hint.op)
          .length
          ? hint.op
          : '';
      this.db.run(
        `INSERT INTO tupa_sync_health_v1(scope,failure,action,problem) VALUES(?,?,?,?)
        ON CONFLICT(scope) DO UPDATE SET failure=excluded.failure,action=excluded.action,problem=excluded.problem`,
        this.scope,
        Date.now(),
        recoveryAction(error),
        op,
      );
    } catch {
      // A failing driver must never hide the original sync error.
    }
  }

  private async uploadPending(sent: readonly Edit[]) {
    const uploaded = new Set<string>();
    for (const change of sent) {
      const hash = change.patch.assetId;
      if (typeof hash !== 'string' || uploaded.has(hash)) continue;
      const [file] = this.rows(
        'SELECT hash,body FROM tupa_pending_files_v1 WHERE scope=? AND op=?',
        change.op,
      );
      if (!file) {
        const [row] = this.rows(
          'SELECT manifest,generation FROM tupa_pending_large_files_v1 WHERE scope=? AND op=?',
          change.op,
        );
        if (!row) continue;
        if (!this.provider.uploadLarge) throw Error('asset_upload_unsupported');
        const manifest = assetManifest(JSON.parse(String(row.manifest)));
        if (manifest.hash !== hash) throw Error('asset_corrupt');
        const check = () => {
          this.checkSelection();
          if (
            !this.rows(
              `SELECT 1 FROM tupa_pending_large_files_v1 f WHERE f.scope=? AND f.op=? AND f.generation=?
             AND NOT EXISTS(SELECT 1 FROM tupa_paused_v1 p WHERE p.scope=f.scope AND p.id=?)`,
              change.op,
              Number(row.generation),
              change.id,
            ).length
          )
            throw Error('asset_queue_changed');
        };
        check();
        await this.provider.uploadLarge(manifest, check);
        check();
        uploaded.add(hash);
        continue;
      }
      if (!this.provider.upload) throw Error('asset_upload_unsupported');
      const data = new Uint8Array(file.body as Uint8Array).buffer;
      if (file.hash !== hash || (await assetHash(data)) !== hash) throw Error('asset_corrupt');
      this.checkAccess();
      this.checkSelection();
      await this.provider.upload(hash, data);
      uploaded.add(hash);
    }
  }

  private async reconcile(maxBatches = Number.MAX_SAFE_INTEGER) {
    this.checkSelection();
    // A finite cut keeps a busy editor from blocking completion indefinitely.
    const [last] = this.rows('SELECT max(seq) AS seq FROM tupa_outbox_v1 WHERE scope=?');
    const end = Number(last!.seq);
    const [pending] = this.rows('SELECT name FROM tupa_new_zones_v1 WHERE scope=?');
    if (pending) {
      if (!this.provider.ensureZone) throw Error('zone_creation_unsupported');
      const receipt = await this.provider.ensureZone(String(pending.name));
      this.checkAccess();
      if (receipt.id !== this.zoneId || receipt.name !== pending.name)
        throw Error('invalid_zone_receipt');
      this.db.run('DELETE FROM tupa_new_zones_v1 WHERE scope=?', this.scope);
    }
    await this.pull();
    for (let batchIndex = 0; batchIndex < maxBatches; batchIndex++) {
      this.checkSelection();
      const batch = this.rows(
        `SELECT data FROM tupa_outbox_v1 o WHERE o.scope=? AND o.seq<=?
         AND (?=0 OR EXISTS (SELECT 1 FROM tupa_docs_v1 d WHERE d.scope=o.scope AND d.id=o.id
           AND d.type IN (SELECT value FROM json_each(?))))
         AND NOT EXISTS(SELECT 1 FROM tupa_paused_v1 p WHERE p.scope=o.scope AND p.id=o.id)
         ORDER BY o.seq LIMIT 10`,
        end,
        Number(!!this.writable),
        this.writeKey ?? '[]',
      );
      if (!batch.length) {
        if (
          this.writeKey &&
          this.rows(
            `SELECT 1 FROM tupa_outbox_v1 o JOIN tupa_docs_v1 d ON d.scope=o.scope AND d.id=o.id
           WHERE o.scope=? AND o.seq<=? AND d.type NOT IN (SELECT value FROM json_each(?)) LIMIT 1`,
            end,
            this.writeKey,
          ).length
        )
          throw Error('not_writable');
        return;
      }
      // Leave room for request framing under the server's 1 MiB limit.
      const sent: Edit[] = [];
      let size = 0;
      for (const row of batch) {
        size += new TextEncoder().encode(String(row.data)).length;
        if (!core().tupa_fits(sent.length + 1, size)) break;
        sent.push(queued(row));
      }
      if (!sent.length) throw Error('operation_too_large');
      await this.uploadPending(sent);
      this.checkSelection();
      // A second foreground or background worker may have paused this record
      // while a later attachment in the same batch was still uploading.
      if (
        sent.some((change) => typeof change.patch.assetId === 'string') &&
        this.rows(
          'SELECT 1 FROM tupa_paused_v1 WHERE scope=? AND id IN (' +
            sent.map(() => '?').join(',') +
            ') LIMIT 1',
          ...sent.map((change) => change.id),
        ).length
      )
        throw Error('sync_paused');
      this.checkAccess();
      // A retry may have committed even when the transport loses its receipt.
      // Never permit a correction based on an older rejection in that case.
      this.db.run(
        'DELETE FROM tupa_rejected_v1 WHERE scope=? AND op IN (' +
          sent.map(() => '?').join(',') +
          ')',
        this.scope,
        ...sent.map((item) => item.op),
      );
      const cursor = this.status().cursor;
      const checkpoint = this.checkpoint(cursor);
      const { items } = await this.provider
        .push(
          sent.map((m) => ({ ...m })),
          checkpoint ? cursor + '.' + checkpoint : undefined,
        )
        .catch((error: unknown) => {
          this.checkAccess();
          const hint = rejection(error);
          const failed = hint && sent[hint.index];
          if (
            hint &&
            failed?.type &&
            failed.id === hint.id &&
            failed.op === hint.op &&
            (isFinancial(failed.type) ||
              linkedFact(failed.type) ||
              (!failed.type.startsWith('tupa.') && hint.reason === 'invalid_app_fields'))
          ) {
            this.db.run(
              `INSERT OR REPLACE INTO tupa_rejected_v1(scope,op,reason)
          SELECT scope,op,? FROM tupa_outbox_v1 WHERE scope=? AND op=?`,
              hint.reason,
              this.scope,
              hint.op,
            );
          }
          throw error;
        });
      this.checkAccess();
      let ids = 0;
      let zones = 0;
      for (let i = 0; i < Math.min(sent.length, items.length); i++) {
        const receipt = recordEnvelope.safeParse(items[i]);
        if (!receipt.success) continue;
        if (receipt.data.id === sent[i]!.id) ids |= 1 << i;
        if (receipt.data.zoneId === this.zoneId) zones |= 1 << i;
      }
      if (!core().tupa_receipts(sent.length, items.length, ids, zones))
        throw Error('invalid_receipt');
      // A replay returns the original receipt, which can predate another device's edits.
      // Wait for the authoritative feed before removing any local operations.
      await this.pull();
      this.atomic(() => {
        const bases = new Map<string, CloudRecord>();
        const queuedOps = new Set(
          this.rows(
            'SELECT op FROM tupa_outbox_v1 WHERE scope=? AND op IN (' +
              sent.map(() => '?').join(',') +
              ')',
            ...sent.map((change) => change.op),
          ).map((row) => row.op),
        );
        let confirmed = 0;
        for (const [slot, change] of sent.entries()) {
          let base = bases.get(change.id);
          if (!base) {
            const [row] = this.rows(
              'SELECT base FROM tupa_docs_v1 WHERE scope=? AND id=?',
              change.id,
            );
            if (!row?.base) throw Error('unconfirmed_write');
            base = decode(row.base);
            bases.set(change.id, base);
          }
          const keys = [...Object.keys(change.patch), ...change.unset].map((key) => 'p:' + key);
          if (change.deleted !== undefined) keys.push('deleted');
          confirmed = core().tupa_confirm(
            confirmed,
            slot,
            Number(queuedOps.delete(change.op)),
            base.updatedAt < change.clock ? -1 : Number(base.updatedAt > change.clock),
            fieldEvidence(keys, change.clock, base),
          );
        }
        // The SQLite trigger releases only this operation's source, even for shared hashes.
        if (core().tupa_settle(sent.length, confirmed, 0) !== 2) throw Error('unconfirmed_write');
        for (const m of sent)
          this.db.run('DELETE FROM tupa_outbox_v1 WHERE scope=? AND op=?', this.scope, m.op);
        for (const base of bases.values()) this.project(base);
      });
    }
  }

  /** Bound record pushes, preserving active and paused work across repeated runs. */
  async syncBatches(limit = 1) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw Error('invalid_budget');
    if (this.running) throw Error('sync_in_progress');
    this.catchingUp = true;
    this.running = this.reconcile(limit)
      .catch((error) => {
        this.noteFailure(error);
        throw error;
      })
      .finally(() => {
        this.catchingUp = false;
        this.running = undefined;
      });
    await this.running;
    const more = !!this.rows(`SELECT 1 FROM tupa_outbox_v1 o WHERE o.scope=? AND NOT EXISTS(
      SELECT 1 FROM tupa_paused_v1 p WHERE p.scope=o.scope AND p.id=o.id) LIMIT 1`).length;
    return { ...this.status(), more };
  }

  sync() {
    if (this.catchingUp) return Promise.reject(new Error('sync_in_progress'));
    this.running ??= this.reconcile()
      .then(
        () => {
          this.checkAccess();
          this.db.run(
            `INSERT INTO tupa_sync_health_v1(scope,success) VALUES(?,?)
        ON CONFLICT(scope) DO UPDATE SET success=excluded.success,action=NULL,problem=NULL`,
            this.scope,
            Date.now(),
          );
        },
        (error) => {
          this.noteFailure(error);
          throw error;
        },
      )
      .finally(() => {
        this.running = undefined;
      });
    return this.running;
  }

  /** Opt into foreground polling. Call stop() before releasing the connection. */
  start(options: { intervalMs?: number; onError: (error: unknown) => void }) {
    this.checkAccess();
    const interval = options.intervalMs ?? 30000;
    if (!Number.isSafeInteger(interval) || interval < 1) throw Error('invalid_interval');
    void this.stop();
    let active = false;
    let rerun = false;
    const schedule = (delay = 0) => {
      if (active) {
        rerun = true;
        return;
      }
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        this.timer = undefined;
        active = true;
        void this.sync()
          .catch((error: unknown) => {
            if (error instanceof Error && error.message === 'replica_locked') void this.stop();
            options.onError(error);
          })
          .finally(() => {
            active = false;
            if (this.schedule === schedule) schedule(rerun ? 0 : interval);
            rerun = false;
          });
      }, delay);
    };
    this.schedule = schedule;
    schedule();
  }

  stop() {
    this.schedule = undefined;
    clearTimeout(this.timer);
    this.timer = undefined;
    return this.running;
  }
}
