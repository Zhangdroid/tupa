import { z } from 'zod';
import { kind, uuid, upgrade, type CloudRecord } from '@tupa/schemas';
import { requireThat, type Arg } from '../core/platform';
import { normalize, type Records } from './records';
const date = z
  .string()
  .refine((s) => Number.isFinite(Date.parse(s)))
  .transform((s) => new Date(s).toISOString());
export const page = z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0);
export const count = z.coerce.number().int().min(1).max(100).default(30);
const query = z.object({
  type: kind.optional(),
  q: z.string().trim().max(256).optional(),
  tag: z.string().max(128).optional(),
  source: z.string().max(1024).optional(),
  folder: uuid.optional(),
  from: date.optional(),
  to: date.optional(),
  deleted: z.enum(['0', '1']).default('0'),
  limit: count,
  offset: page,
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  km: z.coerce.number().positive().max(20040).optional(),
});
export async function list(records: Records, filter: unknown) {
  const f = query.parse(filter);
  requireThat(!records.who.member || f.deleted === '0', 403, 'owner_required');
  const where = ['zone=?', 'deleted=?'];
  const params: Arg[] = [records.zone, Number(f.deleted)];
  const add = (condition: string, ...values: Arg[]) => {
    where.push(condition);
    params.push(...values);
  };
  if (f.from) add('occurred>=?', f.from);
  if (f.to) add('occurred<?', f.to);
  if (f.type) add('type=?', f.type);
  if (records.who.app)
    add('type IN (SELECT value FROM json_each(?))', JSON.stringify(records.who.app.read));
  if (f.source) add('source=?', f.source);
  if (f.folder) add("json_extract(doc,'$.payload.folderId')=?", f.folder);
  if (f.tag)
    add("EXISTS (SELECT 1 FROM json_each(records.doc,'$.payload.tags') t WHERE t.value=?)", f.tag);
  let match: string | undefined;
  if (f.q) {
    const term = normalize(f.q);
    if (/^[a-z0-9 ]+$/.test(term) && term.trim())
      match = term
        .trim()
        .split(/ +/)
        .map((t) => '"' + t + '"*')
        .join(' AND ');
    else {
      // Check after normalization: a full-width query can become ASCII.
      // A literal containing a multibyte character cannot match ASCII-only text.
      if (/[^\p{ASCII}]/u.test(term)) where.push('length(CAST(search AS BLOB)) > length(search)');
      add('instr(search,?)>0', term);
    }
  }
  if (f.lat !== undefined || f.lng !== undefined || f.km !== undefined) {
    requireThat(f.lat !== undefined && f.lng !== undefined && f.km !== undefined);
    const coord = (axis: string, name: string) =>
      `coalesce(json_extract(doc,'$.payload.location.${axis}'),(SELECT json_extract(details,'$.metadata.${name}') FROM memory_docs d WHERE d.zone=records.zone AND d.id=records.id AND d.op=records.op))`;
    const lat = coord('lat', 'latitude'),
      lng = coord('lng', 'longitude');
    const radians = Math.PI / 180;
    add(
      `sin(${lat}*?)*?+cos(${lat}*?)*?*cos((${lng}-?)*?)>=?`,
      radians,
      Math.sin(f.lat * radians),
      radians,
      Math.cos(f.lat * radians),
      f.lng,
      radians,
      Math.cos(f.km / 6371),
    );
  }
  const filters = where.join(' AND ');
  const order = 'ORDER BY occurred DESC,id DESC';
  const pageArgs = [...params, f.limit + 1, f.offset];
  // Rare matches should seek directly to the matching rows. Common terms
  // benefit from the ordered timeline and early LIMIT. Use one snapshot,
  // with LIMIT 0 skipping the unused branch before it touches records.
  const rows = match
    ? await records.db.all<{ doc: string }>(
        `WITH hits AS MATERIALIZED (
           SELECT rowid AS hit FROM record_fts WHERE record_fts MATCH ? LIMIT 257
         )
         SELECT * FROM (
           SELECT doc FROM hits CROSS JOIN records ON records.rowid=hits.hit
           WHERE ${filters} ${order}
           LIMIT CASE WHEN (SELECT count(*) FROM hits)<=256 THEN ? ELSE 0 END OFFSET ?
         ) UNION ALL SELECT * FROM (
           SELECT doc FROM records WHERE rowid IN (
             SELECT rowid FROM record_fts WHERE record_fts MATCH ?
           ) AND ${filters} ${order}
           LIMIT CASE WHEN (SELECT count(*) FROM hits)>256 THEN ? ELSE 0 END OFFSET ?
         )`,
        match,
        ...pageArgs,
        match,
        ...pageArgs,
      )
    : await records.db.all<{ doc: string }>(
        `SELECT doc FROM records WHERE ${filters} ${order} LIMIT ? OFFSET ?`,
        ...pageArgs,
      );
  return {
    items: rows.slice(0, f.limit).map((row) => upgrade(JSON.parse(row.doc) as CloudRecord)),
    next: rows.length > f.limit ? f.offset + f.limit : null,
  };
}
