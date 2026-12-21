import {
  kind,
  mutation,
  payload,
  recordEnvelope,
  uuid,
  validate,
  type CloudRecord,
  type Mutation,
  type Payload,
} from '@tupa/schemas';
import { assetHash } from './assets';
import { CloudError, type SyncProvider, type TupaClient } from './index';
import type { OfflineSQLite, ReplicaScope } from './offline';

export { icsConnector } from './connector-ics';
export { tableConnector, type TableMapping } from './connector-table';

export interface ConnectorItem {
  key: string;
  /** Lexically increasing per key. Use an empty string for unversioned snapshots. */
  revision: string;
  payload: Payload;
}

/** A read-only snapshot. The source never receives a host client or credentials. */
export interface Connector {
  readonly kind: string;
  readonly type: string;
  /** All fields owned by this connector, including optional ones. */
  readonly fields: readonly string[];
  /** Non-secret column selection. Changing it requires a new source identity. */
  readonly mapping?: unknown;
  read(): Promise<readonly ConnectorItem[]>;
  /** Optional ordered traversal. Omit next at the end of one pass. */
  page?(after: string): Promise<{ items: readonly ConnectorItem[]; next?: string }>;
}

export interface ConnectorReport {
  more?: boolean;
  ignored?: number;
  created: number;
  updated: number;
  unchanged: number;
  stale: number;
  conflicts: Array<{ source: string; reason: 'edited' | 'duplicate' | 'ambiguous' }>;
}

export interface ConnectorReview {
  source: string;
  reason: 'ignored' | 'edited' | 'duplicate' | 'ambiguous';
  current: CloudRecord;
  op: string;
  proposed: Payload;
  unset: string[];
  revision: string;
  token: string;
}

const schema = `
CREATE TABLE IF NOT EXISTS tupa_connector_scan_v1 (
 profile TEXT PRIMARY KEY, position TEXT NOT NULL, generation INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS tupa_connector_mapping_v1 (
 profile TEXT PRIMARY KEY, mapping TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tupa_connector_v1 (
 profile TEXT NOT NULL, source TEXT NOT NULL, id TEXT NOT NULL,
 stamp TEXT NOT NULL DEFAULT '', op TEXT NOT NULL DEFAULT '', blocked TEXT NOT NULL DEFAULT '',
 revision TEXT NOT NULL DEFAULT '', digest TEXT NOT NULL DEFAULT '',
 pending TEXT NOT NULL DEFAULT '', PRIMARY KEY(profile,source)
);
CREATE INDEX IF NOT EXISTS tupa_connector_retry_v1 ON tupa_connector_v1(profile) WHERE pending!='';
`;

function id() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  let ms = Date.now();
  for (let i = 5; i >= 0; i--) {
    b[i] = ms % 256;
    ms = Math.floor(ms / 256);
  }
  b[6] = 112 | (b[6]! & 15);
  b[8] = 128 | (b[8]! & 63);
  const s = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return [s.slice(0, 8), s.slice(8, 12), s.slice(12, 16), s.slice(16, 20), s.slice(20)].join('-');
}

function canonical(value: unknown) {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, (v as Record<string, unknown>)[k]]),
        )
      : v,
  );
}

function hash(value: unknown) {
  return assetHash(new TextEncoder().encode(canonical(value)).buffer);
}

interface Checkpoint {
  source: string;
  id: string;
  stamp: string;
  op: string;
  blocked: '' | 'edited' | 'duplicate' | 'ignored';
  revision: string;
  digest: string;
  pending: string;
}
type Pending = { change: Mutation; revision: string; digest: string };

/** Keep one durable, private SQLite database per installation. */
export class ConnectorRunner {
  private readonly profile: string;
  private readonly zone: string;
  private readonly provider: SyncProvider;
  private readonly fields: string[];
  private readonly type: string;
  private running: Promise<ConnectorReport> | undefined;
  private resolving = false;

  constructor(
    private readonly db: OfflineSQLite,
    scope: ReplicaScope,
    client: Pick<TupaClient, 'syncProvider'>,
    sourceId: string,
    private readonly connector: Connector,
  ) {
    const origin = new URL(scope.origin);
    if (
      origin.pathname !== '/' ||
      origin.search ||
      origin.hash ||
      origin.username ||
      origin.password ||
      scope.grantId !== undefined ||
      !scope.accountId ||
      !sourceId.trim() ||
      !connector.kind.trim()
    )
      throw Error('invalid_connector_scope');
    this.zone = uuid.parse(scope.zoneId);
    this.provider = client.syncProvider(scope);
    if (!this.provider.assertScope) throw Error('unbound_provider');
    this.provider.assertScope(scope);
    this.type = kind.parse(connector.type);
    this.fields = [...new Set(connector.fields)].sort();
    if (!this.fields.length || this.fields.length > 128) throw Error('invalid_connector_fields');
    payload.parse(Object.fromEntries(this.fields.map((k) => [k, null])));
    this.profile = canonical([
      origin.origin,
      scope.accountId,
      this.zone,
      sourceId,
      connector.kind,
      this.type,
    ]);
    db.exec(schema);
    if (connector.page)
      db.run(
        "INSERT OR IGNORE INTO tupa_connector_scan_v1(profile,position) VALUES(?,'')",
        this.profile,
      );
    if (connector.mapping !== undefined) {
      const mapping = canonical(connector.mapping);
      db.run(
        'INSERT OR IGNORE INTO tupa_connector_mapping_v1(profile,mapping) VALUES(?,?)',
        this.profile,
        mapping,
      );
      const [saved] = db.all(
        'SELECT mapping FROM tupa_connector_mapping_v1 WHERE profile=?',
        this.profile,
      );
      if (saved?.mapping !== mapping) throw Error('connector_mapping_changed');
    }
  }

  status() {
    const [row] = this.db.all(
      `SELECT count(NULLIF(stamp,'')) AS confirmed,count(NULLIF(pending,'')) AS pending,
      count(*) FILTER(WHERE blocked IN ('edited','duplicate')) AS blocked
      FROM tupa_connector_v1 WHERE profile=?`,
      this.profile,
    );
    return {
      confirmed: Number(row!.confirmed),
      pending: Number(row!.pending),
      blocked: Number(row!.blocked),
    };
  }

  run({ maxWrites = Number.MAX_SAFE_INTEGER }: { maxWrites?: number } = {}) {
    if (this.resolving) throw Error('connector_busy');
    if (!Number.isSafeInteger(maxWrites) || maxWrites < 1) throw Error('invalid_write_budget');
    this.running ??= this.reconcile(maxWrites).finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async page(after: string) {
    const page = this.connector.page
      ? await this.connector.page(after)
      : { items: await this.connector.read() };
    if (
      page.next !== undefined &&
      (!page.items.length ||
        typeof page.next !== 'string' ||
        page.next <= after ||
        page.next.length > 2048)
    )
      throw Error('invalid_connector_cursor');
    return { items: this.validateItems(page.items), next: page.next };
  }

  private async *traverse() {
    let after = '';
    for (;;) {
      const { items, next } = await this.page(after);
      for (const item of items) yield item;
      if (!next) return;
      after = next;
    }
  }

  /** Confirmed rows absent from a complete read. Never infer a deletion. */
  async previewMissing({ after = '', limit = 50 }: { after?: string; limit?: number } = {}) {
    if (this.running || this.resolving) throw Error('connector_busy');
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500)
      throw Error('invalid_preview_limit');
    this.resolving = true;
    try {
      const rows = this.db.all(
        `SELECT id,source FROM tupa_connector_v1 WHERE profile=? AND source>? AND stamp!=''
        AND blocked='' AND pending='' ORDER BY source LIMIT ?`,
        this.profile,
        after,
        limit + 1,
      );
      const candidates = new Map(
        rows.slice(0, limit).map((row) => [String(row.source), String(row.id)]),
      );
      if (candidates.size)
        for await (const { key } of this.traverse())
          candidates.delete('connector:v1:' + (await hash([this.profile, key])));
      return {
        examined: Math.min(rows.length, limit),
        missing: [...candidates].map(([source, id]) => ({ source, id })),
        ...(rows.length > limit ? { next: String(rows[limit - 1]!.source) } : {}),
      };
    } finally {
      this.resolving = false;
    }
  }

  private validateItems(items: readonly ConnectorItem[]) {
    const seen = new Set<string>();
    return items.map(({ key, revision, payload: data }) => {
      if (typeof key !== 'string' || !key.trim() || seen.has(key) || typeof revision !== 'string')
        throw Error('invalid_connector_item');
      seen.add(key);
      const patch = payload.parse(data);
      if (Object.keys(patch).some((k) => !this.fields.includes(k)))
        throw Error('undeclared_connector_field');
      validate(this.type, patch);
      // Include the complete set of field clocks in the v1 record byte budget.
      const clocks = Object.fromEntries(this.fields.map((k) => ['p:' + k, '0'.repeat(57)]));
      if (
        new TextEncoder().encode(JSON.stringify({ payload: patch, clocks })).length + 1024 >
        128 * 1024
      )
        throw Error('connector_record_too_large');
      return { key, revision, patch };
    });
  }

  private checkpoint(source: string) {
    return this.db.all(
      'SELECT * FROM tupa_connector_v1 WHERE profile=? AND source=?',
      this.profile,
      source,
    )[0] as unknown as Checkpoint | undefined;
  }

  /** Includes ignored entries so the user can review a prior choice. */
  holds() {
    return this.db
      .all(
        "SELECT source,blocked FROM tupa_connector_v1 WHERE profile=? AND blocked!='' ORDER BY source",
        this.profile,
      )
      .map((row) => ({ source: String(row.source), reason: String(row.blocked) }));
  }

  private async inspect(source: string) {
    if (!this.provider.connectorTarget) throw Error('connector_review_unsupported');
    const row = this.checkpoint(source);
    if (!row || row.pending) throw Error('connector_not_reviewable');
    let match: { revision: string; patch: Payload } | undefined;
    for await (const { key, revision, patch } of this.traverse()) {
      if ('connector:v1:' + (await hash([this.profile, key])) !== source) continue;
      if (match) throw Error('invalid_connector_item');
      match = { revision, patch };
    }
    if (match) {
      const { revision, patch } = match;
      if (revision < row.revision) throw Error('stale_source');
      const digest = await hash(patch);
      if (!row.blocked && (!revision || revision !== row.revision || digest === row.digest))
        throw Error('connector_not_reviewable');
      const target = await this.provider.connectorTarget(source, this.type);
      const current = recordEnvelope.parse(target.record);
      const op = uuid.parse(target.op);
      if (
        current.zoneId !== this.zone ||
        current.source !== source ||
        current.type !== this.type ||
        (row.stamp && current.id !== row.id)
      )
        throw Error('invalid_connector_target');
      const unset = this.fields.filter((k) => !Object.hasOwn(patch, k));
      const token = await hash([this.profile, row, current, op, patch, unset, revision]);
      const review: ConnectorReview = {
        source,
        reason: row.blocked || 'ambiguous',
        current,
        op,
        proposed: patch,
        unset,
        revision,
        token,
      };
      return { row, review, digest };
    }
    throw Error('source_item_missing');
  }

  async review(source: string) {
    if (this.running || this.resolving) throw Error('connector_busy');
    return (await this.inspect(source)).review;
  }

  /** Keep a cloud edit on hold, or apply only the reviewed source fields. */
  async resolve(reviewed: ConnectorReview, choice: 'keep-cloud' | 'use-source') {
    if (this.running || this.resolving) throw Error('connector_busy');
    if (choice !== 'keep-cloud' && choice !== 'use-source') throw Error('invalid_choice');
    this.resolving = true;
    try {
      const { row, review, digest } = await this.inspect(reviewed.source);
      if (canonical(review) !== canonical(reviewed)) throw Error('review_changed');
      const { current, source, op, proposed, unset, revision } = review;
      const keep = choice === 'keep-cloud';
      if (!keep && current.deleted) throw Error('record_deleted');
      const same =
        Object.entries(proposed).every(
          ([k, v]) => canonical(current.payload[k]) === canonical(v),
        ) && unset.every((k) => !Object.hasOwn(current.payload, k));
      const change: Mutation = {
        id: current.id,
        op: id(),
        type: this.type,
        source,
        patch: proposed,
        unset,
        expected: current.updatedAt,
        expectedOp: op,
      };
      const pending = { change, revision, digest };
      const staged = !keep && !same ? JSON.stringify(pending) : '';
      this.db.exec('BEGIN IMMEDIATE');
      try {
        if (canonical(this.checkpoint(source)) !== canonical(row)) throw Error('review_changed');
        if (keep)
          this.db.run(
            "UPDATE tupa_connector_v1 SET blocked='ignored' WHERE profile=? AND source=?",
            this.profile,
            source,
          );
        else
          this.db.run(
            `UPDATE tupa_connector_v1 SET id=?,stamp=?,op=?,revision=?,digest=?,pending=?,blocked='' WHERE profile=? AND source=?`,
            current.id,
            current.updatedAt,
            op,
            revision,
            same ? digest : row.digest,
            staged,
            this.profile,
            source,
          );
        this.db.exec('COMMIT');
      } catch (error) {
        this.db.exec('ROLLBACK');
        throw error;
      }
      if (!staged) return;
      const report = this.report();
      await this.send(
        { ...row, id: current.id, stamp: current.updatedAt, op, pending: staged },
        pending,
        report,
      );
      if (report.conflicts.length) throw Error('review_changed');
    } finally {
      this.resolving = false;
    }
  }

  private report(): ConnectorReport {
    return { created: 0, updated: 0, unchanged: 0, stale: 0, conflicts: [] };
  }

  private async reconcile(remaining: number) {
    const report = this.report();
    const cursor = this.connector.page
      ? this.db.all(
          'SELECT position,generation FROM tupa_connector_scan_v1 WHERE profile=?',
          this.profile,
        )[0]
      : undefined;
    const { items, next } = await this.page(cursor ? String(cursor.position) : '');
    // Drain ambiguous writes first, even if the new snapshot omitted the item.
    const retried = new Map<string, Pending>();
    for (const row of this.db.all(
      "SELECT * FROM tupa_connector_v1 WHERE profile=? AND pending!=''",
      this.profile,
    )) {
      if (remaining-- === 0) return { ...report, more: true };
      const entry = row as unknown as Checkpoint;
      const pending = JSON.parse(entry.pending) as Pending;
      await this.send(entry, pending, report);
      retried.set(entry.source, pending);
    }
    for (const { key, revision, patch } of items) {
      const source = 'connector:v1:' + (await hash([this.profile, key]));
      const digest = await hash(patch);
      const retry = retried.get(source);
      if (
        retry &&
        ((retry.digest === digest && retry.revision === revision) ||
          report.conflicts.some((c) => c.source === source))
      )
        continue;
      const row = this.checkpoint(source);
      if (row?.pending) throw Error('connector_busy');
      if (row?.blocked === 'ignored') {
        report.ignored = (report.ignored ?? 0) + 1;
        continue;
      }
      if (row?.blocked) {
        report.conflicts.push({ source, reason: row.blocked });
        continue;
      }
      if (row && revision < row.revision) {
        report.stale++;
        continue;
      }
      if (row && digest === row.digest) {
        if (revision > row.revision)
          this.db.run(
            `UPDATE tupa_connector_v1 SET revision=? WHERE profile=? AND source=? AND stamp=? AND revision<? AND pending='' AND blocked=''`,
            revision,
            this.profile,
            source,
            row.stamp,
            revision,
          );
        report.unchanged++;
        continue;
      }
      if (row && revision && revision === row.revision) {
        report.conflicts.push({ source, reason: 'ambiguous' });
        continue;
      }
      if (remaining-- === 0) return { ...report, more: true };
      // Stamp absent optional fields as well, protecting against older offline edits.
      const change: Mutation = {
        id: row?.id ?? id(),
        op: id(),
        type: this.type,
        source,
        patch,
        unset: this.fields.filter((k) => !Object.hasOwn(patch, k)),
        ...(row ? { expected: row.stamp, expectedOp: row.op } : {}),
      };
      const pending = { revision, digest, change };
      const encoded = JSON.stringify(pending);
      if (row) {
        this.db.run(
          `UPDATE tupa_connector_v1 SET pending=? WHERE profile=? AND source=? AND stamp=? AND revision=? AND pending='' AND blocked=''`,
          encoded,
          this.profile,
          source,
          row.stamp,
          row.revision,
        );
      } else {
        this.db.run(
          'INSERT OR IGNORE INTO tupa_connector_v1(profile,source,id,pending) VALUES(?,?,?,?)',
          this.profile,
          source,
          change.id,
          encoded,
        );
      }
      const [saved] = this.db.all(
        'SELECT * FROM tupa_connector_v1 WHERE profile=? AND source=?',
        this.profile,
        source,
      );
      if (saved?.pending !== encoded) throw Error('connector_busy');
      await this.send(saved as unknown as Checkpoint, pending, report);
    }
    if (cursor) {
      this.db.run(
        'UPDATE tupa_connector_scan_v1 SET position=?,generation=generation+1 WHERE profile=? AND generation=?',
        next ?? '',
        this.profile,
        Number(cursor.generation),
      );
      if (next) report.more = true;
    }
    return report;
  }

  private async send(row: Checkpoint, pending: Pending, report: ConnectorReport) {
    const change = mutation.parse(pending.change);
    if (
      change.source !== row.source ||
      change.type !== this.type ||
      change.id !== row.id ||
      (change.expected ?? '') !== row.stamp ||
      (change.expectedOp ?? '') !== row.op ||
      change.deleted !== undefined ||
      (await hash(change.patch)) !== pending.digest
    )
      throw Error('invalid_connector_checkpoint');
    try {
      const { items } = await this.provider.push([change]);
      const receipt = recordEnvelope.parse(items[0]);
      if (
        items.length !== 1 ||
        receipt.id !== row.id ||
        receipt.type !== this.type ||
        receipt.zoneId !== this.zone ||
        receipt.source !== row.source ||
        receipt.deleted ||
        receipt.updatedAt <= row.stamp ||
        Object.entries(change.patch).some(
          ([k, v]) => canonical(receipt.payload[k]) !== canonical(v),
        ) ||
        change.unset.some((k) => Object.hasOwn(receipt.payload, k))
      )
        throw Error('invalid_connector_receipt');
      this.db.run(
        `UPDATE tupa_connector_v1 SET stamp=?,op=?,revision=?,digest=?,pending='' WHERE profile=? AND source=? AND pending=?`,
        receipt.updatedAt,
        change.op,
        pending.revision,
        pending.digest,
        this.profile,
        row.source,
        row.pending,
      );
      if (row.stamp) report.updated++;
      else report.created++;
    } catch (error) {
      if (
        !(error instanceof CloudError) ||
        error.status !== 409 ||
        !['revision_conflict', 'duplicate_source'].includes(error.message)
      )
        throw error;
      const reason = error.message === 'duplicate_source' ? 'duplicate' : 'edited';
      this.db.run(
        "UPDATE tupa_connector_v1 SET pending='', blocked=? WHERE profile=? AND source=? AND pending=?",
        reason,
        this.profile,
        row.source,
        row.pending,
      );
      report.conflicts.push({ source: row.source, reason });
    }
  }
}
