import { time, uuid, type CloudRecord } from '@tupa/schemas';
import { formatter } from '@tupa/schemas/wall-time';
import { canonicalScope } from './access-lock';
import type { OfflineReplica, OfflineSQLite } from './offline';

export interface EventSelection {
  origin: string;
  accountId: string;
  grantId?: never;
  zones: readonly { zoneId: string; replica: OfflineReplica }[];
  timeZone: string;
  fromDay: string;
  toDay: string;
  /** Maximum live events scanned across the selected replicas. */
  maxEvents?: number;
}

function day(value: string) {
  if (
    !/^\d{4}-\d\d-\d\d$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value
  )
    throw Error('invalid_timeline_day');
  return value;
}

function instant(input: unknown) {
  if (typeof input !== 'string' || input.length > 64) throw Error('invalid_timeline_event');
  const value = time.parse(input);
  // Preserve any sub-millisecond precision for comparisons across UTC offsets.
  const suffix = /\.(\d+)/.exec(value)?.[1]?.slice(3).replace(/0+$/, '') ?? '';
  return new Date(value).toISOString().replace('Z', suffix + 'Z');
}

function eventRow(record: CloudRecord, format: Intl.DateTimeFormat) {
  const { start, end, title, status } = record.payload;
  if (
    typeof title !== 'string' ||
    title.length > 1024 ||
    typeof start !== 'string' ||
    start.length > 64 ||
    (typeof status === 'string' && status.length > 1024)
  )
    throw Error('invalid_timeline_event');
  const parts = Object.fromEntries(
    format.formatToParts(new Date(start)).map((p) => [p.type, p.value]),
  );
  const localDay = [parts.year!.padStart(4, '0'), parts.month, parts.day].join('-');
  return {
    zoneId: record.zoneId,
    id: record.id,
    start: instant(start),
    end: end === undefined ? null : instant(end),
    localDay,
    localTime: [parts.hour, parts.minute, parts.second].join(':'),
    title,
    status: typeof status === 'string' ? status : null,
  };
}
type Row = ReturnType<typeof eventRow>;
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** A transient owner-only view over one explicitly selected local SQLite snapshot. */
export function previewEventTimeline(db: OfflineSQLite, input: EventSelection) {
  const { zones, timeZone, maxEvents = 2048 } = input;
  if (
    input.grantId !== undefined ||
    !zones.length ||
    zones.length > 16 ||
    new Set(zones.map((z) => z.zoneId)).size !== zones.length
  )
    throw Error('invalid_timeline_selection');
  if (!Number.isSafeInteger(maxEvents) || maxEvents < 1 || maxEvents > 10000)
    throw Error('invalid_timeline_budget');
  const from = day(input.fromDay),
    to = day(input.toDay);
  if (from >= to) throw Error('invalid_timeline_day');
  const format = formatter(timeZone);
  const entries: Row[] = [];
  const groups = new Map<string, Row[]>();
  let examined = 0;
  db.exec('BEGIN');
  try {
    for (const { zoneId, replica } of zones) {
      const scope = canonicalScope({
        origin: input.origin,
        accountId: input.accountId,
        zoneId: uuid.parse(zoneId),
      });
      replica.assertScope(scope, db);
      let after = '';
      for (;;) {
        const batch = replica.list({ type: 'tupa.event', limit: 16, after });
        for (const record of batch) {
          if (++examined > maxEvents) throw Error('timeline_budget_exceeded');
          if (
            record.zoneId !== zoneId ||
            record.type !== 'tupa.event' ||
            record.deleted ||
            record.id <= after
          )
            throw Error('invalid_timeline_event');
          after = record.id;
          const row = eventRow(record, format);
          if (row.localDay < from || row.localDay >= to) continue;
          entries.push(row);
          const { eventUid, status } = record.payload;
          if (
            typeof eventUid !== 'string' ||
            eventUid.length > 1024 ||
            !eventUid.trim() ||
            (status !== undefined && typeof status !== 'string')
          )
            continue;
          const key = JSON.stringify([eventUid, row.start]);
          const group = groups.get(key) ?? [];
          group.push(row);
          groups.set(key, group);
        }
        if (batch.length < 16) break;
      }
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  const order = (a: Row, b: Row) =>
    compare(a.start.slice(0, -1), b.start.slice(0, -1)) ||
    compare(a.zoneId, b.zoneId) ||
    compare(a.id, b.id);
  const candidates = [];
  for (const group of groups.values()) {
    const distinct = new Set(group.map((row) => row.zoneId)).size;
    if (distinct < 2) continue;
    group.sort(order);
    const first = group[0]!;
    const same = group.every(
      (row) => row.end === first.end && row.status === first.status && row.title === first.title,
    );
    candidates.push({
      reason:
        distinct !== group.length
          ? ('multiple_in_zone' as const)
          : same
            ? ('same_schedule' as const)
            : ('different_details' as const),
      members: group.map(({ zoneId, id }) => ({ zoneId, id })),
      first,
    });
  }
  return {
    timeZone,
    examined,
    entries: entries.sort(order),
    candidates: candidates
      .sort((a, b) => order(a.first, b.first))
      .map(({ reason, members }) => ({ reason, members })),
  };
}
