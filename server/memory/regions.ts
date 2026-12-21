import { z } from 'zod';
import type { DB, Arg } from '../core/platform';
import { currentSeries } from './evidence';
import { tokens } from './terms';

const lng = z.number().min(-180).max(180);
const lat = z.number().min(-90).max(90);
const position = z.tuple([lng, lat]);
type Point = z.infer<typeof position>;
type Polygon = Point[][];

function cross(a: Point, b: Point, p: Point) {
  return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
}
function between(a: number, b: number, p: number) {
  return p >= Math.min(a, b) && p <= Math.max(a, b);
}
function touches(a: Point, b: Point, p: Point) {
  return cross(a, b, p) === 0 && between(a[0], b[0], p[0]) && between(a[1], b[1], p[1]);
}
function intersects(a: Point, b: Point, c: Point, d: Point) {
  return (
    touches(a, b, c) ||
    touches(a, b, d) ||
    touches(c, d, a) ||
    touches(c, d, b) ||
    (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0)
  );
}

// Ray casting in longitude/latitude space. Include the outer edge and
// conservatively exclude the boundary of any hole.
function within(ring: Point[], p: Point) {
  let found = false;
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1]!,
      b = ring[i]!;
    if (touches(a, b, p)) return true;
    const startAbove = a[1] > p[1];
    const endAbove = b[1] > p[1];
    if (startAbove === endAbove) continue;
    const side = cross(a, b, p);
    if (startAbove ? side < 0 : side > 0) found = !found;
  }
  return found;
}
function contains(rings: Polygon, p: Point) {
  return within(rings[0]!, p) && !rings.some((ring, i) => i > 0 && within(ring, p));
}

// Bound work before testing self-intersections. This format handles local
// polygons only. Never silently wrap across the antimeridian or fix bad rings.
function valid(rings: Polygon) {
  if (!rings.length || rings.some((r) => r.length < 4)) return false;
  const points = rings.flat();
  if (points.length > 512) return false;
  const xs = points.map((p) => p[0]);
  if (Math.max(...xs) - Math.min(...xs) >= 180) return false;
  for (const [i, ring] of rings.entries()) {
    const first = ring[0]!,
      last = ring.at(-1)!;
    if (first[0] !== last[0] || first[1] !== last[1]) return false;
    if (
      i > 0 &&
      (!within(rings[0]!, first) ||
        rings.some((other, j) => j > 0 && j !== i && within(other, first)))
    )
      return false;
    for (let j = 1; j < ring.length; j++) {
      const a = ring[j - 1]!,
        b = ring[j]!,
        c = ring[j + 1] ?? ring[1]!;
      if (touches(a, b, c) || touches(b, c, a)) return false;
      for (let k = 0; k <= i; k++) {
        const other = rings[k]!;
        for (let n = 1; n < (i === k ? j - 1 : other.length); n++) {
          if (i === k && n === 1 && j === ring.length - 1) continue;
          if (intersects(a, b, other[n - 1]!, other[n]!)) return false;
        }
      }
    }
  }
  return true;
}
const geometry = z.strictObject({
  type: z.literal('Polygon'),
  coordinates: z.array(z.array(position).min(4).max(512)).min(1).max(16).refine(valid),
});
const name = z.string().trim().min(1).max(80);
const aliases = z.array(name).min(1).max(20);
const region = z.strictObject({ id: name, version: name, aliases, geometry });
type Region = z.infer<typeof region>;
export type RegionCatalog = () => readonly Region[];

export function loadRegions(raw: string | undefined, catalog?: RegionCatalog) {
  const entries: unknown = JSON.parse(raw || '[]');
  if (!Array.isArray(entries)) throw Error('invalid_regions');
  const supplied = catalog?.() ?? [];
  if (entries.length + supplied.length > 128) throw Error('invalid_regions');
  const regions = z.array(region).parse([...entries, ...supplied]);
  if (new Set(regions.map((r) => r.id)).size !== regions.length) throw Error('duplicate_region');
  return regions;
}

interface Label {
  id: string;
  version: string;
  aliases: string[];
  geometry?: Region['geometry'];
}
export type Resolution =
  | { state: 'unresolved' | 'ambiguous' | 'limited' }
  | { state: 'resolved'; region: Region };

function longName(alias: string) {
  return /\p{Script=Han}/u.test(alias) ? alias.length >= 2 : tokens(alias).join('').length >= 3;
}

export async function resolveRegion(
  db: DB,
  catalog: Region[],
  query: string,
  zone?: string,
): Promise<Resolution> {
  const choices: Label[] = [...catalog];
  if (zone) {
    const places = await db.all<{ id: string; op: string; name: string; aliases: string | null }>(
      `
      SELECT id,op,json_extract(doc,'$.payload.name') AS name,
        substr(json_extract(doc,'$.payload.entityV1.aliases'),1,4097) AS aliases
      FROM records WHERE zone=? AND type='tupa.place' AND deleted=0
        AND json_type(doc,'$.payload.regionV1')='object' LIMIT 65`,
      zone,
    );
    if (places.length > 64) return { state: 'limited' };
    for (const place of places) {
      if (place.aliases && place.aliases.length > 4096) continue;
      const list = aliases.safeParse([
        place.name,
        ...(place.aliases ? JSON.parse(place.aliases) : []),
      ]);
      if (list.success) choices.push({ id: place.id, version: place.op, aliases: list.data });
    }
  }
  const phrase = ' ' + tokens(query).join(' ') + ' ';
  const matched = new Map<Label, string[]>();
  for (const label of choices) {
    const names = label.aliases.filter(longName);
    for (const alias of label.aliases) {
      const parts = tokens(alias);
      if (!parts.length) continue;
      if (phrase.includes(' ' + parts.join(' ') + ' ')) {
        if (!longName(alias)) return { state: 'ambiguous' };
        matched.set(label, names);
      }
    }
  }
  if (matched.size > 1) return { state: 'ambiguous' };
  const match = [...matched][0];
  if (!match) return { state: 'unresolved' };
  const [label, names] = match;
  if (label.geometry)
    return { state: 'resolved', region: { ...label, geometry: label.geometry, aliases: names } };
  // Read just the matching shape, at the same revision and within this zone.
  const [row] = await db.all<{ shape: string }>(
    `SELECT json_extract(doc,'$.payload.regionV1') AS shape
    FROM records WHERE zone=? AND id=? AND op=? AND deleted=0`,
    zone!,
    label.id,
    label.version,
  );
  if (!row || row.shape.length > 32768) return { state: 'unresolved' };
  const shape = geometry.safeParse(JSON.parse(row.shape));
  return shape.success
    ? { state: 'resolved', region: { ...label, geometry: shape.data, aliases: names } }
    : { state: 'unresolved' };
}

export function coordinatePart(location: unknown, meta: { latitude?: number; longitude?: number }) {
  const data = location as { lng: number; lat: number } | undefined;
  const point = position.safeParse(data ? [data.lng, data.lat] : [meta.longitude, meta.latitude]);
  if (point.success)
    return {
      anchor: data ? 'payload.location' : 'exif.location',
      excerpt: 'coordinates: ' + JSON.stringify(point.data),
    };
}

export async function locate(
  db: DB,
  region: Region,
  scope: string,
  typed: string,
  args: Arg[],
  after: string,
  limit: number,
) {
  const rows = await db.all<{ part: number; id: string; excerpt: string }>(
    `
    SELECT m.rowid AS part,m.id,m.excerpt FROM memory_parts m
    JOIN memory_docs d ON d.zone=m.zone AND d.id=m.id
    JOIN records r ON r.id=d.id AND r.zone=d.zone AND r.op=d.op
    WHERE m.zone ` +
      scope +
      typed +
      ` AND r.deleted=0 AND m.id>? AND ${currentSeries}
      AND m.anchor IN ('payload.location','exif.location') ORDER BY m.id LIMIT 513`,
    ...args,
    after,
  );
  const hits: number[] = [];
  let next: string | null = null;
  for (const [i, row] of rows.entries()) {
    if (i === 512 || hits.length === limit) {
      next = rows[i - 1]!.id;
      break;
    }
    const point = JSON.parse(row.excerpt.slice('coordinates: '.length)) as Point;
    if (contains(region.geometry.coordinates, point)) hits.push(row.part);
  }
  return { hits, next };
}
