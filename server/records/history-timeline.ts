import { time, type CloudRecord } from '@tupa/schemas';
import {
  dayFields,
  instantFields,
  historyQuery,
  multiZoneHistoryQuery,
  type MultiZoneHistoryPage,
  timelineFact,
  type HistoryPage,
} from '@tupa/schemas/timeline';
import { session } from '../api/request';
import { recheckPrincipal } from '../auth/credentials';
import { digest, requireThat, type Platform, type Principal, type Arg } from '../core/platform';

// Identifiers and JSON paths come only from the portable field catalog.
function selectField(fields: readonly (readonly string[])[], fallback: string) {
  const branches = fields
    .map(([kind, path]) => `WHEN '${kind}' THEN json_extract(r.doc,'$.payload.${path}')`)
    .join(' ');
  return `CASE r.type ${branches} ELSE ${fallback} END`;
}
const temporal = {
  recorded: "json_extract(r.doc,'$.createdAt')",
  occurred: `coalesce(json_extract(r.doc,'$.payload.occurredAt'),${selectField(instantFields, 'NULL')})`,
  day: selectField(dayFields, "json_extract(r.doc,'$.payload.date')"),
};
// JS truncates sub-millisecond precision while SQLite normally rounds.
// Keep page order, range filtering and the displayed instant in agreement.
const utc = `strftime('%Y-%m-%dT%H:%M:%fZ', CASE
  WHEN substr(raw,20,1)='.' AND substr(raw,24,1) GLOB '[0-9]'
  THEN substr(raw,1,23) || CASE WHEN substr(raw,-1)='Z' THEN 'Z' ELSE substr(raw,-6) END
  ELSE raw END)`;
function bound(value: string | undefined, day: boolean) {
  if (!value) return;
  if (day) {
    requireThat(value.length === 10);
    return value;
  }
  requireThat(time.safeParse(value).success && Number.isFinite(Date.parse(value)));
  return new Date(value).toISOString();
}

export async function timelineHistory(
  platform: Platform,
  p: Principal,
  raw: unknown,
): Promise<HistoryPage> {
  session(p);
  return { zoneId: p.zoneId, ...(await readHistory(platform, p, historyQuery.parse(raw))) };
}

export async function multiZoneHistory(
  platform: Platform,
  p: Principal,
  raw: unknown,
): Promise<MultiZoneHistoryPage> {
  session(p);
  requireThat(p.zone === null && !p.guest, 403, 'session_required');
  const { zoneIds, ...query } = multiZoneHistoryQuery.parse(raw);
  zoneIds.sort();
  return { zoneIds, ...(await readHistory(platform, p, query, zoneIds)) };
}

async function readHistory(
  platform: Platform,
  p: Principal,
  { axis, type, source, limit, after, from, to }: ReturnType<typeof historyQuery.parse>,
  selected?: string[],
) {
  const zones = selected ?? [p.zoneId];
  const parameters = zones.map(() => '?').join(',');
  const { db } = platform;
  const day = axis === 'day';
  const start = bound(from, day);
  const end = bound(to, day);
  requireThat(!start || !end || start < end);
  // Bind the snapshot to all and only the named zones. Check the full set
  // again before releasing results so a missing zone never causes a partial page.
  async function head() {
    const rows = await db.all<{ id: string; seq: number }>(
      `SELECT z.id,(SELECT coalesce(max(seq),0) FROM changes WHERE zone=z.id) AS seq
       FROM zones z JOIN spaces s ON s.id=z.space
       WHERE s.owner=? AND z.space=? AND z.id IN (${parameters}) ORDER BY z.id`,
      p.user,
      p.space,
      ...zones,
    );
    requireThat(rows.length === zones.length, 404, 'zone_not_found');
    return selected ? JSON.stringify(rows.map(({ id, seq }) => [id, seq])) : rows[0]!.seq;
  }
  const generation = await head();
  const cursor = async (at: string, zone: string, id: string) => {
    // Retain the existing single-zone cursor format and digest.
    const position = selected ? [at, zone, id] : [at, id];
    const checksum = await digest(
      JSON.stringify([
        'timeline',
        selected ?? p.zoneId,
        generation,
        axis,
        type,
        source,
        start,
        end,
        ...position,
      ]),
    );
    return [...position, checksum].join('~');
  };
  const where = [`r.zone IN (${parameters})`, 'r.deleted=0'];
  const args: Arg[] = [...zones];
  if (type) {
    where.push('r.type=?');
    args.push(type);
  }
  if (source) {
    where.push('r.source=?');
    args.push(source);
  }
  // Bound application-side parsing, even when a legacy unvalidated field
  // has a plausible shape but is not a real ISO date.
  const filters = [day ? "at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'" : 'at IS NOT NULL'];
  if (start) {
    filters.push('at>=?');
    args.push(start);
  }
  if (end) {
    filters.push('at<?');
    args.push(end);
  }
  if (after) {
    const [at, second, third] = after.split('~');
    const [zone, id] = selected ? [second, third] : [p.zoneId, second];
    requireThat(
      at && zone && id && after === (await cursor(at, zone, id)),
      409,
      'timeline_changed',
    );
    filters.push('(at<? OR (at=? AND (zone,id)>(?,?)))');
    args.push(at, at, zone, id);
  }
  const rows = await db.all<{
    zone: string;
    doc: string;
    id: string;
    at: string;
    revision: string;
    seq: number;
  }>(
    `WITH selected AS (
      SELECT r.zone,r.id,r.op,${temporal[axis]} AS raw FROM records r WHERE ${where.join(' AND ')}
      ), ordered AS (
      SELECT zone,id,op,${day ? 'raw' : utc} AS at FROM selected WHERE typeof(raw)='text'
      ), page AS (
      SELECT * FROM ordered WHERE ${filters.join(' AND ')} ORDER BY at DESC,zone,id LIMIT ?
      )
      SELECT p.zone,p.id,p.op AS revision,p.at,c.seq,c.doc FROM page p
      JOIN changes c ON c.zone=p.zone AND c.op=p.op AND c.id=p.id ORDER BY p.at DESC,p.zone,p.id`,
    ...args,
    limit + 1,
  );
  const page: Omit<HistoryPage, 'zoneId'> = { version: 1, axis, items: [] };
  for (const row of rows.slice(0, limit)) {
    const fact = timelineFact(JSON.parse(row.doc) as CloudRecord, row.revision, row.seq);
    if (!fact || (axis === 'occurred' && !fact.occurredAt) || (day && !fact.day)) continue;
    page.items.push(fact);
  }
  if (rows.length > limit) {
    const last = rows[limit - 1]!;
    page.next = await cursor(last.at, last.zone, last.id);
  }
  requireThat((await head()) === generation, 409, 'timeline_changed');
  await recheckPrincipal(platform, p);
  return page;
}
