import { z } from 'zod';
import type { CloudRecord } from './index';

// Keep these targets disjoint from the original private entity reference kinds.
export const businessTarget = z.enum([
  'tupa.book',
  'tupa.bookmark',
  'tupa.note',
  'tupa.document',
  'tupa.file',
  'tupa.task',
  'tupa.reminder',
  'tupa.trip',
  'tupa.booking',
  'tupa.collection',
]);

export const businessEndpoints = {
  'tupa.entity.v1.cites': [
    ['tupa.note', 'tupa.task', 'tupa.book', 'tupa.event', 'tupa.booking'],
    ['tupa.book', 'tupa.bookmark', 'tupa.note', 'tupa.document', 'tupa.file'],
  ],
  'tupa.entity.v1.followUp': [
    ['tupa.task', 'tupa.reminder'],
    ['tupa.note', 'tupa.event', 'tupa.booking', 'tupa.trip'],
  ],
  'tupa.entity.v1.itinerary': [
    ['tupa.trip'],
    ['tupa.booking', 'tupa.event', 'tupa.task', 'tupa.place'],
  ],
  'tupa.entity.v1.author': [
    ['tupa.book', 'tupa.document'],
    ['tupa.person', 'tupa.organization'],
  ],
} satisfies Record<string, [string[], string[]]>;
export type BusinessKind = keyof typeof businessEndpoints;
export const businessRelation = z.strictObject({
  kind: z.enum(Object.keys(businessEndpoints) as BusinessKind[]),
  from: z.uuidv7(),
  to: z.uuidv7(),
  origin: z.enum(['manual', 'import']),
});

type Endpoint = Pick<CloudRecord, 'id' | 'zoneId' | 'type' | 'deleted'>;
function allowed(kind: BusinessKind, from: Endpoint, to: Endpoint) {
  const [sources, targets] = businessEndpoints[kind];
  return (
    from.id !== to.id &&
    from.zoneId === to.zoneId &&
    !from.deleted &&
    !to.deleted &&
    sources.includes(from.type) &&
    targets.includes(to.type)
  );
}

export function businessLink(
  kind: BusinessKind,
  from: Endpoint,
  to: Endpoint,
  origin: 'manual' | 'import' = 'manual',
) {
  const payload = businessRelation.parse({ kind, from: from.id, to: to.id, origin });
  if (!z.uuidv7().safeParse(from.zoneId).success || !allowed(kind, from, to))
    throw Error('invalid_business_endpoints');
  return { type: 'tupa.relation' as const, source: kind + ':' + from.id + ':' + to.id, payload };
}

export interface BusinessLink {
  relationId: string;
  kind: BusinessKind;
  origin: 'manual' | 'import';
  direction: 'in' | 'out';
  target: { id: string; type: string };
}

// Derive direct links from a single authorized, reconciled local snapshot.
export function businessLinks(
  zoneId: string,
  recordId: string,
  snapshot: Iterable<CloudRecord>,
): BusinessLink[] {
  const rows = new Map<string, CloudRecord>();
  for (const row of snapshot) if (row.zoneId === zoneId) rows.set(row.id, row);
  const links: BusinessLink[] = [];
  for (const row of rows.values()) {
    if (row.deleted || row.type !== 'tupa.relation') continue;
    const link = businessRelation.safeParse(row.payload);
    if (!link.success) continue;
    const { from, to, kind, origin } = link.data;
    if (from !== recordId && to !== recordId) continue;
    const source = rows.get(from),
      target = rows.get(to);
    if (!source || !target || !allowed(kind, source, target)) continue;
    const other = from === recordId ? target : source;
    links.push({
      relationId: row.id,
      kind,
      origin,
      direction: from === recordId ? 'out' : 'in',
      target: { id: other.id, type: other.type },
    });
  }
  return links.sort((a, b) =>
    a.relationId < b.relationId ? -1 : a.relationId > b.relationId ? 1 : 0,
  );
}
