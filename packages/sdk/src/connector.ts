import {
  kind,
  mutation,
  payload,
  recordEnvelope,
  uuid,
  validate,
  type Mutation,
  type Payload,
} from '@tupa/schemas';
import { assetHash } from './assets';
import { CloudError, type SyncProvider, type TupaClient } from './index';
import type { OfflineSQLite, ReplicaScope } from './offline';

export { icsConnector } from './connector-ics';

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
  read(): Promise<readonly ConnectorItem[]>;
}

export interface ConnectorReport {
  created: number;
  updated: number;
  unchanged: number;
  stale: number;
  conflicts: Array<{ source: string; reason: 'edited' | 'duplicate' | 'ambiguous' }>;
}

const schema = `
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
  blocked: '' | 'edited' | 'duplicate';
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
  }

  status() {
    const [row] = this.db.all(
      `SELECT count(NULLIF(stamp,'')) AS confirmed,count(NULLIF(pending,'')) AS pending,
      count(NULLIF(blocked,'')) AS blocked
      FROM tupa_connector_v1 WHERE profile=?`,
      this.profile,
    );
    return {
      confirmed: Number(row!.confirmed),
      pending: Number(row!.pending),
      blocked: Number(row!.blocked),
    };
  }

  run() {
    this.running ??= this.reconcile().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async reconcile() {
    const report: ConnectorReport = {
      created: 0,
      updated: 0,
      unchanged: 0,
      stale: 0,
      conflicts: [],
    };
    const seen = new Set<string>();
    const items = (await this.connector.read()).map(({ key, revision, payload: data }) => {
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
    // Drain ambiguous writes first, even if the new snapshot omitted the item.
    const retried = new Map<string, Pending>();
    for (const row of this.db.all(
      "SELECT * FROM tupa_connector_v1 WHERE profile=? AND pending!=''",
      this.profile,
    )) {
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
      const row = this.db.all(
        'SELECT * FROM tupa_connector_v1 WHERE profile=? AND source=?',
        this.profile,
        source,
      )[0] as unknown as Checkpoint | undefined;
      if (row?.pending) throw Error('connector_busy');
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
            `UPDATE tupa_connector_v1 SET revision=? WHERE profile=? AND source=? AND stamp=? AND revision<? AND pending=''`,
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
