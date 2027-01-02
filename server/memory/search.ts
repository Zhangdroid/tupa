import { z } from 'zod';
import { locate, resolveRegion } from './regions';
import { kind, uuid } from '@tupa/schemas';
import { requireThat, type Platform, type Principal, type Arg, type DB } from '../core/platform';
import { datedTypes } from '../apps/declarations';
import type { AppView } from '../apps/view';
import { currentSeries, searchEvidence } from './evidence';
import { expanded, tokens } from './terms';
import { normalize } from '../records/records';
import { dayBounds, dayFor, driving, eventTypes, validZone } from './events';

export const memoryQuery = z.strictObject({
  q: z.string().trim().min(1).max(512),
  type: kind.optional(),
  day: z.iso.date().optional(),
  inside: z.boolean().optional(),
  after: uuid.optional(),
  timeZone: z.string().max(100).refine(validZone).optional(),
  scope: z.enum(['zone', 'all', 'selected']).default('zone'),
  zoneIds: z.array(uuid).min(1).max(8).optional(),
  limit: z.number().int().min(1).max(30).default(10),
});
interface Candidate {
  part: number;
  score: number;
  method: 'text' | 'semantic' | 'location';
}
interface Row {
  part: number;
  zone: string;
  id: string;
  op: string;
  type: string;
  series: string | null;
  changed: number;
  start: number | null;
  status: string | null;
  details: string;
  anchor: string;
  excerpt: string;
  title: string;
}
export interface VectorQuery {
  db: DB;
  zone: string;
  model: string;
  vector: number[];
  type?: string | undefined;
}
export type VectorLookup = (
  input: VectorQuery,
) => Promise<{ hits: { part: number; similarity: number }[]; truncated: boolean }>;
export function cosine(a: number[], b: number[]) {
  if (a.length !== b.length) return -1;
  let aa = 0,
    bb = 0,
    ab = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!,
      y = b[i]!;
    aa += x * x;
    bb += y * y;
    ab += x * y;
  }
  return ab / Math.sqrt(aa * bb);
}
// Bounded exact search for small libraries. A host can supply an indexed lookup instead.
export const sqliteVectors: VectorLookup = async ({ db, zone, model, vector, type }) => {
  const hits: { part: number; similarity: number }[] = [];
  let before = Number.MAX_SAFE_INTEGER;
  const pageSize = 64;
  const maxPages = 32;
  let truncated = false;
  for (let i = 0; i < maxPages; i++) {
    // Read a single extra row at the boundary to distinguish a full page from truncation.
    const last = i === maxPages - 1;
    const rows = await db.all<{ part: number; vector: string }>(
      `SELECT p.rowid AS part,p.vector FROM memory_parts p
   JOIN records r ON p.zone=r.zone AND p.id=r.id WHERE p.zone=? AND p.model=? AND p.vector IS NOT NULL
   AND p.rowid<? AND r.deleted=0` +
        (type ? ' AND r.type=?' : '') +
        ' ORDER BY p.rowid DESC LIMIT ?',
      zone,
      model,
      before,
      ...(type ? [type] : []),
      last ? pageSize + 1 : pageSize,
    );
    if (rows.length > pageSize) {
      truncated = true;
      rows.pop();
    }
    for (const row of rows) {
      before = row.part;
      const similarity = cosine(vector, JSON.parse(row.vector));
      if (similarity > 0.28) hits.push({ part: row.part, similarity });
    }
    if (rows.length < pageSize) break;
  }
  return { hits, truncated };
};
export async function coverage(db: DB, zone: string) {
  const [row] = await db.all<{
    pending: number;
    failed: number;
    indexed: number;
    deferred: number;
  }>(
    `SELECT
 (SELECT count(*) FROM memory_jobs WHERE zone=? AND attempts<4) +
 (SELECT count(*) FROM jobs WHERE zone=? AND kind='memory.reindex' AND state IN ('queued','running')) AS pending,
 (SELECT count(*) FROM memory_jobs WHERE zone=? AND attempts>=4) AS failed,
 (SELECT count(*) FROM memory_docs WHERE zone=?) AS indexed,
 (SELECT count(*) FROM memory_jobs j JOIN memory_docs d ON d.zone=j.zone AND d.id=j.id AND d.op=j.op
  WHERE j.zone=? AND j.lease IS NULL AND j.attempts<4 AND j.due>? AND json_extract(d.details,'$.issue')='budget') AS deferred`,
    zone,
    zone,
    zone,
    zone,
    zone,
    Date.now(),
  );
  const { deferred, ...counts } = row!;
  return deferred ? { ...counts, deferred } : counts;
}
const earlier = /\b(?:last|previous|past)\b|上次|上一次|上回/i;
interface Ranked {
  zoneId: string;
  recordId: string;
  type: string;
  title: string;
  score: number;
  event: { start: string | null; status: string } | null;
}
/**
 * Puts the current record first among versions of the same thing: same type, same title and the
 * same query words. Everything else keeps its relevance order, so a newer passing mention never
 * outranks an older record about the subject.
 */
function preferCurrent(
  ranked: Ranked[],
  rows: Row[],
  phrases: string[],
  q: string,
  view: AppView | undefined,
) {
  // Chinese pairs that contain a grammatical particle say nothing about the subject.
  const words = phrases.filter((phrase) => !/[的了吗呢]/.test(phrase));
  const sources = new Map<string, { changed: number; text: string }>();
  for (const row of rows) {
    const key = row.zone + '/' + row.id;
    const text = (sources.get(key)?.text ?? '') + ' ' + tokens(row.excerpt).join(' ') + ' ';
    sources.set(key, { changed: row.changed, text });
  }
  const groups = new Map<string, number[]>();
  ranked.forEach((item, i) => {
    // The order must not reveal a date that an app with only some fields cannot read.
    if (view && !view.whole.includes(item.type)) return;
    const { text } = sources.get(item.zoneId + '/' + item.recordId)!;
    const found = words.filter((phrase) => text.includes(' ' + phrase + ' '));
    const title = normalize(item.title).replace(/^(?:(?:re|fwd?)\s*:\s*)+/, '');
    // Without shared words or a title, only the vector ranking relates the records.
    if (!found.length && title === normalize(item.type)) return;
    const key = JSON.stringify([item.zoneId, item.type, title, found]);
    groups.set(key, [...(groups.get(key) ?? []), i]);
  });
  const now = Date.now();
  const past = earlier.test(q);
  // Lower is better. Events: the next one, then the most recent one. Others: the latest change.
  function age(item: Ranked): [number, number] {
    const start = item.type === 'tupa.email' ? null : item.event?.start;
    if (!start) return [2, -sources.get(item.zoneId + '/' + item.recordId)!.changed];
    const distance = Date.parse(start) - now;
    if (item.event!.status === 'cancelled') return [3, Math.abs(distance)];
    return [Number(distance < 0 !== past), Math.abs(distance)];
  }
  for (const positions of groups.values()) {
    if (positions.length < 2) continue;
    const scores = positions.map((i) => ranked[i]!.score);
    const ordered = positions
      .map((i) => ({ item: ranked[i]!, age: age(ranked[i]!) }))
      .sort((a, b) => a.age[0] - b.age[0] || a.age[1] - b.age[1]);
    ordered.forEach(({ item }, i) => {
      item.score = scores[i]!;
      ranked[positions[i]!] = item;
    });
  }
}
export async function searchMemory(platform: Platform, p: Principal, raw: unknown, view?: AppView) {
  return (await retrieveMemory(platform, p, raw, view)).result;
}
/** Search plus the signals behind the ranking, which stay inside the server. */
export async function retrieveMemory(
  platform: Platform,
  p: Principal,
  raw: unknown,
  view?: AppView,
) {
  requireThat(!p.app || view, 403, 'app_forbidden');
  const { db, memory } = platform;
  requireThat(memory, 503, 'memory_unavailable');
  const f = memoryQuery.parse(raw);
  const all = f.scope !== 'zone';
  const selected = f.scope === 'selected' ? f.zoneIds : undefined;
  requireThat((f.scope === 'selected') === (f.zoneIds !== undefined));
  if (selected) {
    requireThat(p.scope === 'session', 403, 'session_required');
    requireThat(new Set(selected).size === selected.length);
  }
  requireThat(!p.guest && (!all || p.zone === null), 403, 'zone_forbidden');
  requireThat(!f.after || f.inside);
  requireThat(!f.inside || (!all && !f.day));
  const zone = f.timeZone ?? memory.zone;
  const day = f.inside ? undefined : (f.day ?? dayFor(f.q, zone));
  let bounds: ReturnType<typeof dayBounds> | undefined;
  try {
    bounds = day ? dayBounds(day, zone) : undefined;
  } catch {
    requireThat(false, 400, 'invalid_day');
  }
  // Reuse a single parameter for every collector, including region, history and coverage.
  const owned = `SELECT z.id FROM zones z JOIN json_each(?) s
      ON z.id=json_extract(s.value,'$[0]') AND z.space=json_extract(s.value,'$[1]')`;
  const scope = selected
    ? 'IN (' + owned + ')'
    : all
      ? 'IN (SELECT id FROM zones WHERE space=?)'
      : '=?';
  const key = selected
    ? JSON.stringify(selected.map((id) => [id, p.space]))
    : all
      ? p.space
      : p.zoneId;
  async function verifySelection() {
    if (selected)
      requireThat((await db.all(owned, key)).length === selected.length, 404, 'zone_not_found');
  }
  await verifySelection();
  // An app matches whole records of some types and only approved fields of
  // others. Apply the limit inside every collector, so hidden text cannot take
  // the place of a permitted result.
  const args: Arg[] = [
    key,
    ...(f.type ? [f.type] : []),
    ...(view ? [JSON.stringify(view.whole), JSON.stringify(view.anchors)] : []),
  ];
  const typed =
    (f.type ? ' AND r.type=?' : '') +
    (view
      ? ` AND (r.type IN (SELECT value FROM json_each(?)) OR EXISTS(SELECT 1 FROM json_each(?) v
          WHERE json_extract(v.value,'$[0]')=r.type
          AND substr(m.anchor,1,length(json_extract(v.value,'$[1]')))=json_extract(v.value,'$[1]')))`
      : '');
  const privatePlaces = !all && (!view || view.whole.includes('tupa.place'));
  const resolution = day
    ? undefined
    : await resolveRegion(db, memory.regions, f.q, privatePlaces ? p.zoneId : undefined);
  const region = resolution?.state === 'resolved' ? resolution.region : undefined;
  // The original embedding query never contains private aliases from a place.
  const query = expanded(f.q, memory.aliases);
  const match = f.inside
    ? ''
    : region
      ? expanded(f.q, [...memory.aliases, region.aliases]).match
      : query.match;
  const embedding = query.embedding;
  const candidates: Candidate[] = [];
  const positions = region
    ? await locate(db, region, scope, typed, args, f.after ?? '', f.inside ? f.limit : 60)
    : undefined;
  positions?.hits.forEach((part, i) =>
    candidates.push({ part, method: 'location', score: 1.3 / (20 + i) }),
  );
  let vectors: 'disabled' | 'ready' | 'unavailable' | 'limited' = 'disabled';
  const zones = selected ?? [p.zoneId];
  const engines = zones.map((id) => memory.forZone(id, p.admin === 1, { db, type: f.type }));
  const engine = engines[0]!;
  // Explicit multi-zone queries use one local embedding and only a shared model space.
  // Never send the query to HTTP (including loopback) as a side effect of adding a zone.
  const semantic = selected
    ? engines.every((e) => e.inProcessEmbedding && e.space === engine.space)
    : !all;
  let queryVector: number[] | undefined;
  const similarities = new Map<number, number>();
  if (!f.inside && engine.space && semantic) {
    try {
      const { vector } = await engine.run('embed', { text: embedding });
      const hits: { part: number; similarity: number }[] = [];
      let limited = false;
      const types = view ? view.types.filter((type) => !f.type || type === f.type) : [f.type];
      for (const id of zones)
        for (const type of types) {
          const found = await (platform.vectorLookup ?? sqliteVectors)({
            db,
            zone: id,
            model: engine.space,
            vector,
            type,
          });
          limited ||= found.truncated;
          hits.push(...found.hits.sort((a, b) => b.similarity - a.similarity).slice(0, 60));
        }
      queryVector = vector;
      vectors = limited ? 'limited' : 'ready';
      for (const [i, hit] of hits
        .sort((a, b) => b.similarity - a.similarity)
        .slice(0, 60)
        .entries()) {
        similarities.set(hit.part, hit.similarity);
        candidates.push({ part: hit.part, score: 1 / (20 + i), method: 'semantic' });
      }
    } catch {
      vectors = 'unavailable';
    }
  }
  if (match && bounds) {
    const dated = await db.all<{ part: number }>(
      `SELECT m.rowid AS part FROM memory_docs d JOIN memory_parts m ON m.zone=d.zone AND m.id=d.id
   JOIN records r ON r.zone=d.zone AND r.id=d.id JOIN memory_fts ON memory_fts.rowid=m.rowid
   WHERE d.zone ` +
        scope +
        typed +
        (view ? ' AND r.type IN (SELECT value FROM json_each(?))' : '') +
        ' AND d.start>=? AND d.start<? AND memory_fts MATCH ? ORDER BY rank LIMIT 100',
      ...args,
      ...(view ? [JSON.stringify(view.dated)] : []),
      ...bounds,
      match,
    );
    dated.forEach(({ part }, i) =>
      candidates.push({ part, score: 1.4 / (20 + i), method: 'text' }),
    );
  }
  if (match) {
    const text = await db.all<{ part: number }>(
      `SELECT m.rowid AS part FROM memory_fts
  JOIN memory_parts m ON m.rowid=memory_fts.rowid JOIN records r ON r.zone=m.zone AND r.id=m.id
  WHERE memory_fts MATCH ? AND m.zone ` +
        scope +
        typed +
        ' AND r.deleted=0 ORDER BY rank LIMIT 160',
      match,
      ...args,
    );
    text.forEach(({ part }, i) => candidates.push({ part, score: 1.2 / (20 + i), method: 'text' }));
  }
  const ids = JSON.stringify([...new Set(candidates.map((c) => c.part))]);
  const found = await db.all<Row>(
    `SELECT m.rowid AS part,m.zone,m.id,d.op,r.type,d.series,d.changed,d.start,d.status,d.details,m.anchor,m.excerpt,
 substr(coalesce(json_extract(r.doc,'$.payload.title'),json_extract(r.doc,'$.payload.subject'),r.type),1,240) AS title
 FROM memory_parts m JOIN memory_docs d ON d.zone=m.zone AND d.id=m.id
 JOIN records r ON r.zone=d.zone AND r.id=d.id AND r.op=d.op
 WHERE m.rowid IN (SELECT value FROM json_each(?)) AND m.zone ` +
      scope +
      typed +
      ` AND r.deleted=0
 AND ${currentSeries}
 `,
    ids,
    ...args,
  );
  const rows = view ? found.flatMap((row) => view.release(row) ?? []) : found;
  // An exhausted media job must not block unrelated appointments. A missing
  // event projection could contain a cancellation, even outside the requested day.
  // A budget wait happens after deterministic event extraction. Only discount
  // a wait with the exact current projection. An unseen cancellation still blocks an answer.
  const [status] = await db.all<{
    pending: number;
    deferred: number;
    failed: number;
    missingEvents: number;
  }>(
    `SELECT count(*) FILTER (WHERE j.attempts<4) +
      (SELECT count(*) FROM jobs WHERE kind='memory.reindex' AND state IN ('queued','running') AND zone ${scope}) AS pending,
      count(*) FILTER (WHERE ? AND j.attempts<4 AND EXISTS (
        SELECT 1 FROM memory_docs d WHERE d.zone=j.zone AND d.id=j.id AND d.op=j.op
        AND json_extract(d.details,'$.issue')='budget'
      )) AS deferred,
      count(*) FILTER (WHERE j.attempts>=4) AS failed,
      count(*) FILTER (WHERE j.attempts>=4 AND EXISTS (
        SELECT 1 FROM records r WHERE r.zone=j.zone AND r.id=j.id AND r.deleted=0
        AND r.type IN (SELECT value FROM json_each(?))
        AND NOT EXISTS (SELECT 1 FROM memory_docs d WHERE d.zone=r.zone AND d.id=r.id AND d.op=r.op)
      )) AS missingEvents FROM memory_jobs j WHERE j.zone ` +
      scope +
      (view
        ? ` AND EXISTS(SELECT 1 FROM records t WHERE t.zone=j.zone AND t.id=j.id
            AND t.type IN (SELECT value FROM json_each(?)))`
        : ''),
    key,
    Number(!!day),
    JSON.stringify(view?.dated ?? [...eventTypes, ...(bounds ? await datedTypes(db, p.user) : [])]),
    key,
    ...(view ? [JSON.stringify(view.types)] : []),
  );
  await verifySelection();
  const { pending, failed, missingEvents } = status!;
  function describe(row: Row) {
    const details = JSON.parse(row.details) as {
      event?: { drivingTest: boolean; source: string; evidence: string; timeZone: string };
      title?: string;
      metadata: unknown;
      partial: boolean;
    };
    const matches = candidates.filter((c) => c.part === row.part);
    const event = row.status
      ? {
          ...details.event,
          status: row.status,
          start: row.start === null ? null : new Date(row.start).toISOString(),
          localTime:
            row.start === null
              ? null
              : new Intl.DateTimeFormat('en-GB', {
                  timeZone: zone,
                  hour: '2-digit',
                  minute: '2-digit',
                  hourCycle: 'h23',
                }).format(row.start),
        }
      : null;
    const inDay =
      !bounds || (row.start !== null && row.start >= bounds[0] && row.start < bounds[1]);
    const score =
      matches.reduce((s, c) => s + c.score, 0) +
      (bounds && inDay ? 0.12 : 0) +
      (!f.inside && event?.drivingTest && driving.test(f.q) ? 0.06 : 0);
    return {
      zoneId: row.zone,
      recordId: row.id,
      revision: row.op,
      type: row.type,
      title: details.title ?? String(row.title),
      anchor: row.anchor,
      ...(row.anchor.startsWith('pdf:') ? { page: Number(row.anchor.split(':')[1]) } : {}),
      excerpt: row.excerpt.slice(0, 1200),
      methods: [...new Set(matches.map((c) => c.method))],
      score,
      event,
      metadata: details.metadata,
      partial: details.partial,
      inDay,
    };
  }
  const ranked = rows
    .map(describe)
    .sort((a, b) => b.score - a.score || a.recordId.localeCompare(b.recordId));
  const seen = new Set<string>();
  const distinct = ranked.filter((r) => {
    const identity = r.zoneId + '/' + r.recordId;
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
  // A dated question already chooses by day.
  if (!bounds) preferCurrent(distinct, rows, query.phrases, f.q, view);
  const onDay = distinct.filter(
    (r) =>
      r.inDay && r.event?.start && r.event.status !== 'cancelled' && r.methods.includes('text'),
  );
  const likely = driving.test(f.q) ? onDay.filter((r) => r.event?.drivingTest) : onDay;
  const single = likely.length === 1 ? likely[0] : undefined;
  const decision = !day
    ? undefined
    : pending > status!.deferred
      ? 'indexing'
      : missingEvents
        ? 'unverified'
        : likely.length > 1
          ? 'ambiguous'
          : single
            ? 'match'
            : onDay.length
              ? 'unverified'
              : 'no_confirmed_match';
  // Limit discovery only after resolving ambiguity. Always include the answer's evidence.
  const items = distinct.slice(0, f.limit);
  if (decision === 'match' && single) {
    // Prefer a matching passage containing the actual time over a short subject line.
    const evidence = single.event?.evidence;
    const citation =
      evidence &&
      ranked.find(
        (item) =>
          item.zoneId === single.zoneId &&
          item.recordId === single.recordId &&
          item.methods.includes('text') &&
          item.excerpt.includes(evidence),
      );
    const index = items.indexOf(single);
    items[index < 0 ? items.length - 1 : index] = citation || single;
  }
  const result = {
    version: 1 as const,
    timeZone: zone,
    day,
    coverage: {
      pending,
      failed,
      vectors,
      ...(positions ? { locations: positions.next ? 'limited' : 'ready' } : {}),
    },
    ...(resolution
      ? {
          region: region
            ? { state: 'resolved', id: region.id, version: region.version }
            : { state: resolution.state },
        }
      : {}),
    ...(f.inside ? { next: positions?.next ?? null } : {}),
    answer:
      decision === 'match' && single
        ? {
            state: decision,
            zoneId: single.zoneId,
            recordId: single.recordId,
            revision: single.revision,
            start: single.event!.start,
            localTime: single.event!.localTime,
          }
        : decision
          ? { state: decision }
          : undefined,
    items: await Promise.all(
      items.map(async (item) => ({ ...item, evidence: await searchEvidence(item) })),
    ),
  };
  // The closest passage of each record, not only the one shown in the results.
  const similarity = new Map<string, number>();
  for (const row of rows) {
    const value = similarities.get(row.part);
    if (value !== undefined && value > (similarity.get(row.id) ?? -1))
      similarity.set(row.id, value);
  }
  return { result, engine, queryVector, similarity, subjects: query.subjects };
}
