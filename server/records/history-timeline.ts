import { time, type CloudRecord } from '@tupa/schemas';
import {
  dayFields,
  instantFields,
  historyQuery,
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

export async function timelineHistory(platform: Platform, p: Principal, raw: unknown) {
  session(p);
  const { axis, type, source, limit, after, from, to } = historyQuery.parse(raw);
  const zone = p.zoneId;
  const { db } = platform;
  const day = axis === 'day';
  const start = bound(from, day);
  const end = bound(to, day);
  requireThat(!start || !end || start < end);
  const head = async () =>
    (
      await db.all<{ seq: number }>(
        'SELECT coalesce(max(seq),0) AS seq FROM changes WHERE zone=?',
        zone,
      )
    )[0]!.seq;
  const generation = await head();
  const cursor = async (at: string, id: string) =>
    at +
    '~' +
    id +
    '~' +
    (await digest(
      JSON.stringify(['timeline', zone, generation, axis, type, source, start, end, at, id]),
    ));
  const where = ['r.zone=?', 'r.deleted=0'];
  const args: Arg[] = [zone];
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
    const [at, id] = after.split('~');
    requireThat(at && id && after === (await cursor(at, id)), 409, 'timeline_changed');
    filters.push('(at<? OR (at=? AND id>?))');
    args.push(at, at, id);
  }
  const rows = await db.all<{ doc: string; id: string; at: string; revision: string; seq: number }>(
    `WITH selected AS (
      SELECT r.zone,r.id,r.op,${temporal[axis]} AS raw FROM records r WHERE ${where.join(' AND ')}
      ), ordered AS (
      SELECT zone,id,op,${day ? 'raw' : utc} AS at FROM selected WHERE typeof(raw)='text'
      ), page AS (
      SELECT * FROM ordered WHERE ${filters.join(' AND ')} ORDER BY at DESC,id LIMIT ?
      )
      SELECT p.id,p.op AS revision,p.at,c.seq,c.doc FROM page p
      JOIN changes c ON c.zone=p.zone AND c.op=p.op AND c.id=p.id ORDER BY p.at DESC,p.id`,
    ...args,
    limit + 1,
  );
  const page: HistoryPage = { version: 1, zoneId: zone, axis, items: [] };
  for (const row of rows.slice(0, limit)) {
    const fact = timelineFact(JSON.parse(row.doc) as CloudRecord, row.revision, row.seq);
    if (!fact || (axis === 'occurred' && !fact.occurredAt) || (day && !fact.day)) continue;
    page.items.push(fact);
  }
  if (rows.length > limit) {
    const last = rows[limit - 1]!;
    page.next = await cursor(last.at, last.id);
  }
  requireThat((await head()) === generation, 409, 'timeline_changed');
  await recheckPrincipal(platform, p);
  return page;
}
