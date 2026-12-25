import { selectedRecord } from '@tupa/schemas/app-projections';
import { invalidAppFields, type RecordTypeDeclaration } from '@tupa/schemas/apps';
import { writeDeclaration } from '../apps/declarations';
import { mayDelete, sharedGuard } from '../sharing/members';
import { proposalGrant } from '@tupa/schemas/proposals';
import { commitProposal, type ProposalReview } from './proposal-write';
import { protectedDuplicate, validateDuplicateWrite, type DuplicateAction } from './duplicates';
import { linkedFact } from '@tupa/schemas/selected';
import { isFinancial } from '@tupa/schemas/finance';
import { validateDependencies } from './dependencies';
import { validEndpoints } from '@tupa/schemas/entities';
import { defaultCatalog, type RecordCatalog } from '@tupa/schemas/catalog';
import { recordEnvelope as restored } from '@tupa/schemas';
import { mutation, upgrade, uuid, type CloudRecord, type Payload } from '@tupa/schemas';
import {
  bytes,
  id,
  requireThat,
  Failure,
  type DB,
  type Principal,
  type Statement,
} from '../core/platform';

const read = (doc: string) => upgrade(JSON.parse(doc) as CloudRecord);

// For tombstones, look for a live version at the instant of joining or later.
// The history index starts the scan at that record's last version at join.
// An offline edit to an already deleted item does not grant access to its contents.
const membershipVisibility = `, CASE WHEN json_extract(c.doc,'$.deleted') THEN NOT EXISTS(
    SELECT 1 FROM changes v WHERE v.zone=c.zone AND v.id=c.id
    AND v.seq>=coalesce((SELECT max(h.seq) FROM changes h
      WHERE h.zone=c.zone AND h.id=c.id AND h.seq<=?),0)
    AND json_extract(v.doc,'$.deleted')=0
  ) ELSE 0 END AS hidden`;
type Snapshot = { doc: string; hidden?: number };
function visible({ doc, hidden }: Snapshot): CloudRecord {
  const r = read(doc);
  if (!hidden) return r;
  const mark = { ...r, payload: {}, clocks: { deleted: r.clocks.deleted ?? r.updatedAt } };
  delete mark.source;
  return mark;
}

// Independent clients can serialize the same object in different key orders.
// Preserve array order and compare every nested field in a guarded write.
export function orderedJson(data: unknown) {
  return JSON.stringify(data, (_key, value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(
      Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    );
  });
}
// Initial values sort below any normal edit, including an earlier offline
// edit that has not reached the server. An unset field still has a clock.
export function applyInitial(record: CloudRecord, spec: RecordTypeDeclaration) {
  let changed = false;
  for (const [name, { initial }] of Object.entries(spec.fields ?? {})) {
    if (
      initial === undefined ||
      Object.hasOwn(record.payload, name) ||
      Object.hasOwn(record.clocks, 'p:' + name)
    )
      continue;
    record.payload[name] = initial;
    record.clocks['p:' + name] = '0000000000000-000000-00000000-0000-0000-0000-000000000000';
    changed = true;
  }
  return changed;
}

/** What an erased record leaves behind. Nothing can bring it back or write to it again. */
export const isErased = ({ deleted, payload }: CloudRecord) =>
  deleted && !Object.keys(payload).length;

function guarded(type: string) {
  return isFinancial(type) || !!linkedFact(type);
}

export function tick(previous: string | undefined, writer: string) {
  const [ms = '0', counter = '0'] = previous?.split('-') ?? [];
  const now = Math.max(Number(ms), Date.now());
  const next = now === Number(ms) ? Number(counter) + 1 : 0;
  return (
    String(now + Math.floor(next / 1000000)) +
    '-' +
    String(next % 1000000).padStart(6, '0') +
    '-' +
    writer
  );
}
function indexedValues(data: unknown): string[] {
  if (typeof data === 'string' || typeof data === 'number') return [String(data)];
  if (data && typeof data === 'object') return Object.values(data).flatMap(indexedValues);
  return [];
}
export function normalize(value: string) {
  return value.normalize('NFKC').toLowerCase();
}
/** An expense, a payment and a trip name their day inside. */
const inside: Record<string, string> = {
  purchase: 'day',
  repayment: 'day',
  reversal: 'day',
  tripV1: 'startDay',
};
function occurred(r: CloudRecord, start?: string) {
  for (const field of [
    ...(start ? [start] : []),
    'occurredAt',
    'takenAt',
    'start',
    'due',
    'sentAt',
    'date',
    ...(isFinancial(r.type) || r.type === 'tupa.trip' ? Object.keys(inside) : []),
  ]) {
    const found = r.payload[field];
    const day = inside[field];
    const value = day ? (found as Record<string, unknown> | undefined)?.[day] : found;
    if (
      typeof value === 'string' &&
      /^\d{4}-\d\d-\d\d(?:T|$)/.test(value) &&
      Number.isFinite(Date.parse(value))
    )
      return new Date(value).toISOString();
  }
  return new Date(r.createdAt).toISOString();
}

/**
 * Collects writes for one transaction instead of running them. The caller loads the records it edits
 * into `known`, and its transaction must prove that the zone has not changed since.
 */
export interface Staging {
  known: Map<string, CloudRecord>;
  statements: Statement[];
}

export class Records {
  constructor(
    readonly db: DB,
    readonly who: Principal,
    readonly catalog: RecordCatalog = defaultCatalog,
    readonly staging?: Staging,
  ) {}
  get zone() {
    return this.who.zoneId;
  }
  // An app credential sees only its record types. Others look absent, so an ID
  // never reveals that a record of a different type exists.
  private readable(r: CloudRecord) {
    return !this.who.app || this.who.app.read.includes(r.type);
  }
  async get(key: string) {
    if (this.staging) return this.staging.known.get(key);
    const { member } = this.who;
    const [row] = await this.db.all<Snapshot>(
      `SELECT c.doc${member ? membershipVisibility : ''} FROM records c WHERE c.zone=? AND c.id=?`,
      ...(member ? [member.since] : []),
      this.zone,
      uuid.parse(key),
    );
    const r = row && visible(row);
    return r && this.readable(r) ? r : undefined;
  }
  async require(key: string) {
    const r = await this.get(key);
    requireThat(r, 404, 'record_not_found');
    return r;
  }
  async replay(op: string, key: string) {
    if (this.staging) return;
    const [row] = await this.db.all<{ doc: string; id: string }>(
      'SELECT doc,id FROM changes WHERE zone=? AND op=?',
      this.zone,
      op,
    );
    const r = row && read(row.doc);
    if (row) requireThat(row.id === key && this.readable(r!), 409, 'operation_reused');
    return r;
  }
  async write(
    r: CloudRecord,
    op: string,
    prev?: CloudRecord,
    action?: DuplicateAction,
    expectedOp?: string,
    proposal?: ProposalReview,
  ) {
    requireThat(!this.who.app || this.who.app.write.includes(r.type), 403, 'type_forbidden');
    if (this.who.member && r.deleted)
      requireThat(await mayDelete({ db: this.db }, this.who, r.id), 403, 'owner_required');
    // A staged change may create the zone in the same transaction.
    const snapshot = await writeDeclaration(
      this.db,
      this.zone,
      r.type,
      this.staging ? this.who.user : undefined,
    );
    const declared = snapshot?.declaration;
    if (declared && !prev && action !== 'restore' && !r.deleted) applyInitial(r, declared);
    const doc = JSON.stringify(r);
    requireThat(bytes(doc).length <= 128 * 1024, 413, 'record_too_large');
    this.catalog.validate(r.type, r.payload);
    if (r.type === 'tupa.projectionNote') {
      requireThat(
        !this.who.guest &&
          (
            await this.db.all(
              "SELECT 1 FROM zones WHERE id=? AND name='Personal' AND space=?",
              this.zone,
              this.who.space,
            )
          ).length,
        403,
        'private_zone_required',
      );
    }
    if (r.type === 'tupa.relation') {
      const { from, to, kind } = r.payload;
      requireThat(from !== to, 422, 'self_relation');
      const endpoints = await this.db.all<{ id: string; type: string }>(
        "SELECT id,type FROM records WHERE zone=? AND id IN (?,?) AND type!='tupa.relation'",
        this.zone,
        uuid.parse(from),
        uuid.parse(to),
      );
      const source = endpoints.find((row) => row.id === from);
      const target = endpoints.find((row) => row.id === to);
      requireThat(source && target, 422, 'unknown_endpoint');
      requireThat(
        typeof kind === 'string' && validEndpoints(kind, source.type, target.type),
        422,
        'invalid_entity_endpoints',
      );
    }
    if (declared?.fields && action !== 'restore')
      requireThat(
        !invalidAppFields(declared, r.payload, prev?.payload).length,
        422,
        'invalid_app_fields',
      );
    const search = normalize(indexedValues(r.payload).join(' '));
    const values = [
      r.type,
      doc,
      op,
      r.updatedAt,
      occurred(r, declared?.start),
      Number(r.deleted),
      search,
      r.source ?? null,
      this.zone,
      r.id,
    ] as const;
    const [guard, ...auth] = this.who.guest ? sharedGuard(this.who) : (['1'] as Statement);
    let permitted = guard;
    if (this.who.app) {
      permitted = `EXISTS(SELECT 1 FROM sessions a WHERE a.token=? AND a.scope='app'
       AND min(a.expires,a.until_ms)>unixepoch('subsec')*1000)`;
      auth.push(this.who.token);
      // A digest seen in shared fields is not proof of possession. Check on
      // direct writes, sync and restore, including built-in write grants.
      const hash = r.payload.assetId;
      if (
        typeof hash === 'string' &&
        (prev?.payload.assetId !== hash || (prev.deleted && !r.deleted))
      ) {
        const { credential } = this.who.app;
        requireThat(
          declared?.attachments && credential.assetTypes?.includes(r.type),
          403,
          'asset_forbidden',
        );
        const proof =
          'EXISTS(SELECT 1 FROM app_asset_uploads WHERE owner=? AND app=? AND zone=? AND hash=? AND type=?)';
        const args = [this.who.user, credential.appId, this.zone, hash, r.type];
        requireThat(
          (await this.db.all('SELECT 1 WHERE ' + proof, ...args)).length,
          403,
          'asset_forbidden',
        );
        permitted += ' AND ' + proof;
        auth.push(...args);
      }
    }
    if (snapshot) {
      if (this.staging)
        this.staging.statements.push([
          `INSERT INTO change_set_guard(valid) SELECT ${snapshot.guard}`,
          ...snapshot.args,
        ]);
      else {
        permitted += ' AND ' + snapshot.guard;
        auth.push(...snapshot.args);
      }
    }
    if (expectedOp) {
      permitted += ' AND op=?';
      auth.push(expectedOp);
    }
    const generation =
      protectedDuplicate(r) || protectedDuplicate(prev)
        ? await validateDuplicateWrite(this.db, this.who, r, action)
        : await validateDependencies(this.db, this.who, r, prev);
    if (generation !== undefined && !this.staging) {
      permitted += ' AND (SELECT coalesce(max(seq),0) FROM changes WHERE zone=?)=?';
      auth.push(this.zone, generation);
    }
    try {
      // The trigger appends the snapshot and reserves the operation ID in this transaction.
      if (prev) {
        const update =
          'UPDATE records SET type=?,doc=?,op=?,stamp=?,occurred=?,deleted=?,search=?,source=? WHERE zone=? AND id=? AND doc=? AND ' +
          permitted;
        const args = [...values, JSON.stringify(prev), ...auth];
        if (proposal) {
          requireThat(
            expectedOp &&
              !prev.deleted &&
              !r.deleted &&
              proposalGrant.shape.type.safeParse(r.type).success,
            409,
            'proposal_conflict',
          );
          return await commitProposal(this.db, this.who, proposal, r.id, expectedOp, op, [
            update,
            ...args,
          ]);
        }
        return await this.commit(r, [update, ...args]);
      }
      requireThat(!proposal, 409, 'proposal_conflict');
      return await this.commit(r, [
        'INSERT INTO records(type,doc,op,stamp,occurred,deleted,search,source,zone,id) SELECT ?,?,?,?,?,?,?,?,?,? WHERE ' +
          permitted,
        ...values,
        ...auth,
      ]);
    } catch (error) {
      const msg = String(error);
      if (msg.includes('missing_asset')) throw new Failure(422, 'missing_asset');
      if (msg.includes('UNIQUE constraint failed')) {
        if (msg.includes('records.source')) throw new Failure(409, 'duplicate_source');
        return 0;
      }
      throw error;
    }
  }
  private async commit(r: CloudRecord, statement: Statement) {
    if (!this.staging) return this.db.run(...statement);
    this.staging.statements.push(statement);
    this.staging.known.set(r.id, r);
    return 1;
  }
  async restore(data: unknown) {
    const r: CloudRecord = { ...restored.parse(data), zoneId: this.zone };
    requireThat(
      Number(r.updatedAt.slice(0, 13)) <= Date.now() + 120000 &&
        Object.values(r.clocks).every((v) => v <= r.updatedAt),
      422,
      'invalid_clock',
    );
    const old = await this.get(r.id);
    if (old) {
      requireThat(
        JSON.stringify(restored.parse(old)) === JSON.stringify(r),
        409,
        'restore_conflict',
      );
      return old;
    }
    requireThat(await this.write(r, id(), undefined, 'restore'), 409, 'restore_conflict');
    return r;
  }
  async mutate(
    input: unknown,
    mode: 'create' | 'edit' | 'sync' | 'confirm' | 'revoke' = 'sync',
    proposal?: ProposalReview,
  ): Promise<CloudRecord> {
    const m = mutation.parse(input);
    if (proposal)
      requireThat(
        mode === 'edit' && m.expectedOp && this.who.scope === 'session',
        403,
        'session_required',
      );
    requireThat(!m.expectedOp || m.expected !== undefined);
    const review = mode === 'confirm' || mode === 'revoke' ? mode : undefined;
    requireThat(
      Object.keys(m.patch).length <= 256 &&
        !m.unset.some(
          (k) =>
            Object.hasOwn(m.patch, k) || Object.hasOwn(Object.prototype, k) || k === 'prototype',
        ),
    );
    if (m.clock)
      requireThat(Number(m.clock.slice(0, 13)) <= Date.now() + 120000, 422, 'future_clock');
    for (let attempt = 0; attempt < 4; attempt++) {
      const prior = await this.replay(m.op, m.id);
      if (prior) {
        if (
          m.expected !== undefined ||
          guarded(prior.type) ||
          selectedRecord(prior.type, prior.payload, m.patch) ||
          (m.type && guarded(m.type))
        ) {
          requireThat(
            (!m.type || m.type === prior.type) &&
              (!m.clock || m.clock === prior.updatedAt) &&
              (!m.source || m.source === prior.source) &&
              (m.deleted === undefined ||
                (m.deleted === prior.deleted && prior.clocks.deleted === prior.updatedAt)) &&
              Object.values(prior.clocks).filter((stamp) => stamp === prior.updatedAt).length ===
                Object.keys(m.patch).length +
                  new Set(m.unset).size +
                  Number(m.deleted !== undefined) &&
              m.unset.every(
                (k) =>
                  !Object.hasOwn(prior.payload, k) && prior.clocks['p:' + k] === prior.updatedAt,
              ) &&
              Object.entries(m.patch).every(
                ([k, v]) =>
                  prior.clocks['p:' + k] === prior.updatedAt &&
                  orderedJson(prior.payload[k]) === orderedJson(v),
              ),
            409,
            'operation_reused',
          );
        }
        // A member can retry an acknowledged write after leaving and joining
        // again. Acknowledge it without returning a historical snapshot.
        return this.who.member ? this.require(m.id) : prior;
      }
      const old = await this.get(m.id);
      if (mode === 'create') requireThat(!old, 409, 'record_exists');
      if (mode === 'edit' || mode === 'revoke') requireThat(old, 404, 'record_not_found');
      // Even deleting it again would make it look like a record that this member knew. An answer
      // instead of an error lets an offline copy drop its edit and go on.
      if (old && isErased(old)) return old;
      const type = old?.type ?? m.type;
      requireThat(type && (!m.type || m.type === type), 422, 'invalid_type');
      requireThat(!old || !m.source || old.source === m.source, 409, 'immutable_source');
      // A racing review may have applied the same decision before this retry.
      if (review && old && protectedDuplicate(old) && old.deleted === m.deleted) return old;
      const stamp = m.clock ?? tick(old?.updatedAt, this.who.user);
      if (
        guarded(type) ||
        selectedRecord(type, old?.payload, m.patch) ||
        m.expected !== undefined
      ) {
        if (old) {
          requireThat(
            m.expected === old.updatedAt && stamp > old.updatedAt,
            409,
            'revision_conflict',
          );
          requireThat(!isFinancial(type) || type === 'tupa.purchase', 409, 'immutable_repayment');
        } else requireThat(m.expected === undefined && !m.deleted, 409, 'revision_conflict');
      }
      const data: Payload = { ...old?.payload };
      const clocks = { ...old?.clocks };
      const apply = (k: string) => {
        if (Object.hasOwn(clocks, k) && clocks[k]! >= stamp) return false;
        clocks[k] = stamp;
        return true;
      };
      for (const [key, value] of Object.entries(m.patch)) if (apply('p:' + key)) data[key] = value;
      for (const key of m.unset) if (apply('p:' + key)) delete data[key];
      let deleted = old?.deleted ?? false;
      if (m.deleted !== undefined && apply('deleted')) deleted = m.deleted;
      const newest = !old || stamp > old.updatedAt;
      const source = old?.source ?? m.source;
      const r: CloudRecord = {
        id: m.id,
        zoneId: this.zone,
        type,
        ...(source ? { source } : {}),
        schemaVersion: 1,
        createdAt: old?.createdAt ?? new Date().toISOString(),
        updatedAt: newest ? stamp : old.updatedAt,
        updatedBy: newest ? this.who.user : old.updatedBy,
        clocks,
        deleted,
        payload: data,
      };
      if (await this.write(r, m.op, old, review, m.expectedOp, proposal)) return r;
      if (m.expectedOp) {
        // A concurrent retry of this operation must still reach the replay check.
        const [row] = await this.db.all<{ op: string }>(
          'SELECT op FROM records WHERE zone=? AND id=?',
          this.zone,
          m.id,
        );
        if (row?.op !== m.expectedOp)
          requireThat(await this.replay(m.op, m.id), 409, 'revision_conflict');
      }
    }
    throw new Failure(409, 'retry_write');
  }
  async pull(cursor: number, limit: number) {
    // Read one page per type from the index, then merge them in feed order.
    const { app, member } = this.who;
    // Earlier versions stay with the owner. The last change of a record is always in the feed.
    const current = member
      ? 'AND EXISTS(SELECT 1 FROM records r WHERE r.zone=c.zone AND r.id=c.id AND r.op=c.op)'
      : '';
    const rows = await this.db.all<Snapshot & { seq: number }>(
      app
        ? `SELECT c.seq,c.doc FROM json_each(?) t JOIN changes c ON c.seq IN (
             SELECT x.seq FROM changes x WHERE x.zone=? AND json_extract(x.doc,'$.type')=t.value
             AND x.seq>? ORDER BY x.seq LIMIT ?) ORDER BY c.seq LIMIT ?`
        : `SELECT seq,doc${member ? membershipVisibility : ''} FROM changes c WHERE zone=? AND seq>? ${current} ORDER BY seq LIMIT ?`,
      ...(app ? [JSON.stringify(app.read)] : member ? [member.since] : []),
      this.zone,
      cursor,
      ...(app ? [limit + 1] : []),
      limit + 1,
    );
    const items = rows.slice(0, limit).map((row) => ({
      seq: row.seq,
      record: visible(row),
    }));
    return { items, cursor: items.at(-1)?.seq ?? cursor, hasMore: rows.length > limit };
  }
  async history(key: string, offset: number) {
    if (this.who.app) await this.require(key);
    return (
      await this.db.all<{ seq: number; doc: string }>(
        'SELECT seq,doc FROM changes WHERE zone=? AND id=? ORDER BY seq DESC LIMIT 25 OFFSET ?',
        this.zone,
        uuid.parse(key),
        offset,
      )
    ).map((row) => ({ seq: row.seq, record: read(row.doc) }));
  }
  async related(key: string) {
    requireThat(!this.who.app, 403, 'app_forbidden');
    const self = await this.require(key);
    requireThat(!self.deleted, 404, 'record_not_found');
    const rows = await this.db.all<{ edge: string; doc: string }>(
      `SELECT e.doc AS edge,r.doc FROM records e JOIN records r ON r.zone=e.zone AND r.id=CASE WHEN json_extract(e.doc,'$.payload.from')=? THEN json_extract(e.doc,'$.payload.to') ELSE json_extract(e.doc,'$.payload.from') END WHERE e.zone=? AND e.type='tupa.relation' AND e.deleted=0 AND r.deleted=0 AND (json_extract(e.doc,'$.payload.from')=? OR json_extract(e.doc,'$.payload.to')=?) ORDER BY e.id LIMIT 100`,
      key,
      this.zone,
      key,
      key,
    );
    return rows.map((r) => ({ relation: read(r.edge), record: read(r.doc) }));
  }
}
