import { activeGeneration, canonicalScope, lockSchema, scopeKey } from './access-lock';
import { time, uuid, type CloudRecord } from '@tupa/schemas';
import { reminderState } from '@tupa/schemas/reminders';
import type { OfflineReplica, OfflineSQLite, ReplicaScope } from './offline';

export interface ReminderTarget {
  recordId: string;
  devices: readonly string[];
}
export interface ReminderCommand {
  key: string;
  command: string;
  action: 'schedule' | 'cancel';
}
const schema = `
${lockSchema}
CREATE TABLE IF NOT EXISTS tupa_dispatch_profiles_v1 (
 profile TEXT PRIMARY KEY, epoch TEXT NOT NULL, enabled INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tupa_dispatch_slots_v1 (
 profile TEXT NOT NULL, record TEXT NOT NULL, slot TEXT NOT NULL, operation TEXT NOT NULL,
 revision TEXT NOT NULL, pending INTEGER NOT NULL, delivered INTEGER NOT NULL,
 PRIMARY KEY(profile,record), UNIQUE(profile,slot)
);`;

function token() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('');
}

function device(value: string) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value))
    throw Error('invalid_device');
  return value;
}

function active(record: CloudRecord | undefined) {
  if (!record || record.deleted) return;
  if (record.type !== 'tupa.reminder') throw Error('not_reminder');
  const { reminderV1, status, due } = record.payload;
  if (
    status === 'completed' ||
    status === 'cancelled' ||
    (reminderV1 !== undefined && reminderState.parse(reminderV1).state !== 'scheduled')
  )
    return;
  // A lower-clock field can arrive without changing updatedAt.
  const revision = JSON.stringify(
    ['p:title', 'p:due', 'p:timeZone', 'p:reminderV1', 'p:status', 'deleted'].map(
      (k) => record.clocks[k] ?? '',
    ),
  );
  return { revision, due: time.parse(due) };
}

/** Local handoff only. The host supplies a full routing plan and performs OS scheduling. */
export class ReminderDispatch {
  private readonly profile: string;
  private readonly scope: ReplicaScope;
  private epoch: string;

  constructor(
    private readonly db: OfflineSQLite,
    scope: ReplicaScope,
    private readonly deviceId: string,
  ) {
    const origin = new URL(scope.origin);
    if (
      !scope.accountId ||
      scope.grantId === '' ||
      !['https:', 'http:'].includes(origin.protocol) ||
      origin.pathname !== '/' ||
      origin.username ||
      origin.password ||
      origin.search ||
      origin.hash
    )
      throw Error('invalid_scope');
    this.scope = {
      origin: origin.origin,
      accountId: scope.accountId,
      zoneId: uuid.parse(scope.zoneId),
      ...(scope.grantId !== undefined && { grantId: scope.grantId }),
    };
    this.profile = JSON.stringify([this.scope, device(deviceId)]);
    db.exec(schema);
    db.run('INSERT OR IGNORE INTO tupa_dispatch_profiles_v1 VALUES(?,?,1)', this.profile, token());
    this.epoch = String(this.state().epoch);
  }

  private state() {
    return this.db.all(
      'SELECT epoch,enabled FROM tupa_dispatch_profiles_v1 WHERE profile=?',
      this.profile,
    )[0]!;
  }
  private atomic<T>(work: () => T) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  private cancel(record: string) {
    this.db.run(
      "UPDATE tupa_dispatch_slots_v1 SET operation=?,revision='',pending=1 WHERE profile=? AND record=? AND revision!=''",
      token(),
      this.profile,
      record,
    );
  }

  /** Replace the complete routing plan for this device, including omissions. */
  refresh(replica: OfflineReplica, targets: readonly ReminderTarget[]) {
    replica.assertScope(this.scope);
    activeGeneration(this.db, scopeKey(this.scope));
    this.atomic(() => {
      const { epoch, enabled } = this.state();
      if (!enabled || epoch !== this.epoch) throw Error('dispatch_revoked');
      const seen = new Set<string>();
      const desired = new Set<string>();
      for (const target of targets) {
        const id = uuid.parse(target.recordId);
        if (seen.has(id) || !Array.isArray(target.devices)) throw Error('invalid_targets');
        seen.add(id);
        if (!target.devices.map(device).includes(this.deviceId)) continue;
        const current = active(replica.get(id));
        if (!current) continue;
        desired.add(id);
        this.db.run(
          `INSERT INTO tupa_dispatch_slots_v1 VALUES(?,?,?,?,?,1,0)
          ON CONFLICT(profile,record) DO UPDATE SET operation=excluded.operation,
            revision=excluded.revision,pending=1,delivered=0 WHERE revision!=excluded.revision`,
          this.profile,
          id,
          token(),
          token(),
          current.revision,
        );
      }
      for (const row of this.db.all(
        'SELECT record FROM tupa_dispatch_slots_v1 WHERE profile=?',
        this.profile,
      ))
        if (!desired.has(String(row.record))) this.cancel(String(row.record));
    });
  }

  /** Queue cancellation on every device registered for this exact scope. */
  static revokeScope(db: OfflineSQLite, input: ReplicaScope) {
    db.exec(schema);
    const scope = canonicalScope(input);
    const profiles = db.all(
      `SELECT json_extract(profile,'$[1]') AS device FROM tupa_dispatch_profiles_v1
      WHERE json_extract(profile,'$[0]')=? AND enabled=1`,
      JSON.stringify(scope),
    );
    for (const row of profiles) new ReminderDispatch(db, scope, String(row.device)).revoke();
  }

  /** Call on sign-out or lost membership, even without access to the replica. */
  revoke() {
    const next = token();
    this.atomic(() => {
      if (this.state().epoch !== this.epoch) throw Error('dispatch_revoked');
      this.db.run(
        'UPDATE tupa_dispatch_profiles_v1 SET enabled=0,epoch=? WHERE profile=?',
        next,
        this.profile,
      );
      for (const row of this.db.all(
        'SELECT record FROM tupa_dispatch_slots_v1 WHERE profile=?',
        this.profile,
      ))
        this.cancel(String(row.record));
    });
    this.epoch = next;
  }

  /** Only after independent verification of renewed access. */
  authorize() {
    activeGeneration(this.db, scopeKey(this.scope));
    const next = token();
    this.epoch = this.atomic(() => {
      const current = this.state();
      if (current.epoch !== this.epoch) throw Error('dispatch_revoked');
      if (current.enabled) return this.epoch;
      this.db.run(
        'UPDATE tupa_dispatch_profiles_v1 SET enabled=1,epoch=? WHERE profile=?',
        next,
        this.profile,
      );
      return next;
    });
  }

  pending(limit = 50): ReminderCommand[] {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) throw Error('invalid_limit');
    return this.db
      .all(
        `SELECT slot,operation,revision FROM tupa_dispatch_slots_v1 s
      WHERE profile=? AND pending=1 AND (revision='' OR EXISTS(
      SELECT 1 FROM tupa_dispatch_profiles_v1 p WHERE p.profile=s.profile AND epoch=? AND enabled=1))
      ORDER BY revision!='',slot LIMIT ?`,
        this.profile,
        this.epoch,
        limit,
      )
      .map((row) => ({
        key: String(row.slot),
        command: String(row.operation),
        action: row.revision ? 'schedule' : 'cancel',
      }));
  }

  /** Recheck before scheduling and delivery. Titles never enter the dispatch log. */
  resolve(replica: OfflineReplica, command: ReminderCommand) {
    return this.resolveCommand(replica, command, false);
  }

  /** Record an explicit platform delivery receipt for this version on this device. */
  delivered(replica: OfflineReplica, command: ReminderCommand) {
    return !!this.resolveCommand(replica, command, true);
  }

  private resolveCommand(replica: OfflineReplica, command: ReminderCommand, complete: boolean) {
    if (command.action !== 'schedule') return;
    replica.assertScope(this.scope);
    return this.atomic(() => {
      const { epoch, enabled } = this.state();
      if (!enabled || epoch !== this.epoch) return;
      const [row] = this.db.all(
        'SELECT record,revision FROM tupa_dispatch_slots_v1 WHERE profile=? AND slot=? AND operation=? AND delivered=0',
        this.profile,
        command.key,
        command.command,
      );
      if (!row?.revision) return;
      const recordId = String(row.record);
      const current = active(replica.get(recordId));
      if (!current || current.revision !== row.revision) return undefined;
      if (complete)
        this.db.run(
          'UPDATE tupa_dispatch_slots_v1 SET delivered=1,pending=0 WHERE profile=? AND slot=?',
          this.profile,
          command.key,
        );
      return { recordId, due: current.due };
    });
  }

  /** Acknowledge the exact operation after the platform accepts it. */
  acknowledge({ key, command, action }: ReminderCommand) {
    return this.atomic(() => {
      const [row] = this.db.all(
        'SELECT revision FROM tupa_dispatch_slots_v1 WHERE profile=? AND slot=? AND operation=?',
        this.profile,
        key,
        command,
      );
      if (!row || action !== (row.revision ? 'schedule' : 'cancel')) return false;
      if (action === 'cancel')
        this.db.run(
          'DELETE FROM tupa_dispatch_slots_v1 WHERE profile=? AND slot=?',
          this.profile,
          key,
        );
      else
        this.db.run(
          'UPDATE tupa_dispatch_slots_v1 SET pending=0 WHERE profile=? AND slot=?',
          this.profile,
          key,
        );
      return true;
    });
  }
}
