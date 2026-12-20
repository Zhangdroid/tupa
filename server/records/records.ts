import { z } from 'zod';
import {
  clock,
  kind,
  mutation,
  payload,
  time,
  upgrade,
  uuid,
  validate,
  type CloudRecord,
  type Payload,
} from '@tupa/schemas';
import { bytes, id, requireThat, Failure, type DB, type Principal } from '../core/platform';

export const restored = z.strictObject({
  id: uuid,
  zoneId: uuid,
  type: kind,
  source: z.string().min(1).max(1024).optional(),
  schemaVersion: z.literal(1),
  createdAt: time,
  updatedAt: clock,
  updatedBy: z.string().min(1).max(256),
  clocks: z.record(z.string(), clock),
  deleted: z.boolean(),
  payload,
});
const read = (doc: string) => upgrade(JSON.parse(doc) as CloudRecord);
function tick(previous: string | undefined, writer: string) {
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
function occurred(r: CloudRecord) {
  for (const field of ['occurredAt', 'takenAt', 'start', 'due', 'sentAt', 'date']) {
    const value = r.payload[field];
    if (
      typeof value === 'string' &&
      /^\d{4}-\d\d-\d\d(?:T|$)/.test(value) &&
      Number.isFinite(Date.parse(value))
    )
      return new Date(value).toISOString();
  }
  return new Date(r.createdAt).toISOString();
}

export class Records {
  constructor(
    readonly db: DB,
    readonly who: Principal,
  ) {}
  get zone() {
    return this.who.zoneId;
  }
  async get(key: string) {
    const [row] = await this.db.all<{ doc: string }>(
      'SELECT doc FROM records WHERE zone=? AND id=?',
      this.zone,
      uuid.parse(key),
    );
    return row ? read(row.doc) : undefined;
  }
  async require(key: string) {
    const r = await this.get(key);
    requireThat(r, 404, 'record_not_found');
    return r;
  }
  async replay(op: string, key: string) {
    const [row] = await this.db.all<{ doc: string; id: string }>(
      'SELECT doc,id FROM changes WHERE zone=? AND op=?',
      this.zone,
      op,
    );
    if (row) requireThat(row.id === key, 409, 'operation_reused');
    return row ? read(row.doc) : undefined;
  }
  async write(r: CloudRecord, op: string, prev?: CloudRecord) {
    const doc = JSON.stringify(r);
    requireThat(bytes(doc).length <= 128 * 1024, 413, 'record_too_large');
    validate(r.type, r.payload);
    if (r.type === 'tupa.relation') {
      const { from, to } = r.payload;
      requireThat(from !== to, 422, 'self_relation');
      const endpoints = await this.db.all(
        "SELECT id FROM records WHERE zone=? AND id IN (?,?) AND type!='tupa.relation'",
        this.zone,
        uuid.parse(from),
        uuid.parse(to),
      );
      requireThat(endpoints.length === 2, 422, 'unknown_endpoint');
    }
    const search = normalize(indexedValues(r.payload).join(' '));
    const values = [
      r.type,
      doc,
      op,
      r.updatedAt,
      occurred(r),
      Number(r.deleted),
      search,
      r.source ?? null,
      this.zone,
      r.id,
    ] as const;
    const permitted = this.who.guest
      ? `EXISTS(SELECT 1 FROM grants g JOIN contacts c ON c.id=g.contact
       WHERE c.id=? AND g.zone=? AND c.secret=? AND g.role='edit' AND c.state='active'
       AND min(g.expires,c.expires)>unixepoch('subsec')*1000)`
      : '1';
    const auth = this.who.guest ? [this.who.user, this.zone, this.who.token] : [];
    try {
      // The trigger appends the snapshot and reserves the operation ID in this transaction.
      return prev
        ? await this.db.run(
            'UPDATE records SET type=?,doc=?,op=?,stamp=?,occurred=?,deleted=?,search=?,source=? WHERE zone=? AND id=? AND doc=? AND ' +
              permitted,
            ...values,
            JSON.stringify(prev),
            ...auth,
          )
        : await this.db.run(
            'INSERT INTO records(type,doc,op,stamp,occurred,deleted,search,source,zone,id) SELECT ?,?,?,?,?,?,?,?,?,? WHERE ' +
              permitted,
            ...values,
            ...auth,
          );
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
    requireThat(await this.write(r, id()), 409, 'restore_conflict');
    return r;
  }
  async mutate(input: unknown, mode: 'create' | 'edit' | 'sync' = 'sync'): Promise<CloudRecord> {
    const m = mutation.parse(input);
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
      if (prior) return prior;
      const old = await this.get(m.id);
      if (mode === 'create') requireThat(!old, 409, 'record_exists');
      if (mode === 'edit') requireThat(old, 404, 'record_not_found');
      const type = old?.type ?? m.type;
      requireThat(type && (!m.type || m.type === type), 422, 'invalid_type');
      requireThat(!old || !m.source || old.source === m.source, 409, 'immutable_source');
      const stamp = m.clock ?? tick(old?.updatedAt, this.who.user);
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
      if (await this.write(r, m.op, old)) return r;
    }
    throw new Failure(409, 'retry_write');
  }
  async pull(cursor: number, limit: number) {
    const rows = await this.db.all<{ seq: number; doc: string }>(
      'SELECT seq,doc FROM changes WHERE zone=? AND seq>? ORDER BY seq LIMIT ?',
      this.zone,
      cursor,
      limit + 1,
    );
    const items = rows.slice(0, limit).map((row) => ({ seq: row.seq, record: read(row.doc) }));
    return { items, cursor: items.at(-1)?.seq ?? cursor, hasMore: rows.length > limit };
  }
  async history(key: string, offset: number) {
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
