import { z } from 'zod';
import type { CloudRecord, Payload } from './index';

const text = z.string().trim().min(1).max(1024);
const tags = z.array(text);
export const collectionAttributes = z.strictObject({
  favorite: z.boolean().optional(),
  position: z.int().nonnegative().optional(),
});
const options = collectionAttributes.extend({ tags: tags.optional() });
export type CollectionOptions = z.input<typeof options>;
export const collectionMemberKind = 'tupa.entity.v1.collectionMember';
export const collectionTargets = [
  'tupa.book',
  'tupa.note',
  'tupa.place',
  'tupa.photo',
  'tupa.video',
] as const;
/** Most photos have no title, and belong to an album all the same. */
const untitled: ReadonlySet<string> = new Set(['tupa.photo', 'tupa.video']);
const target = z.enum(collectionTargets);
export const collectionRelation = z.strictObject({
  kind: z.literal(collectionMemberKind),
  from: z.uuidv7(),
  to: z.uuidv7(),
  origin: z.enum(['manual', 'import']),
  tags: tags.optional(),
  collectionV1: collectionAttributes.optional(),
});

function settings(input: CollectionOptions) {
  const { tags, ...attributes } = options.parse(input);
  const payload: Payload = {};
  if (tags) payload.tags = [...new Set(tags)];
  const nested: Payload = {};
  if (attributes.position !== undefined) nested.position = attributes.position;
  if (attributes.favorite !== undefined) nested.favorite = attributes.favorite;
  if (Object.keys(nested).length) payload.collectionV1 = nested;
  return payload;
}
export function collectionPayload(title: string, input: CollectionOptions = {}): Payload {
  return { title: text.parse(title), ...settings(input) };
}

type Endpoint = Pick<CloudRecord, 'id' | 'zoneId' | 'type' | 'deleted'>;
export function collectionMembership(
  collection: Endpoint,
  member: Endpoint,
  input: CollectionOptions = {},
) {
  if (
    !z.uuidv7().safeParse(collection.zoneId).success ||
    collection.type !== 'tupa.collection' ||
    !target.safeParse(member.type).success ||
    collection.id === member.id ||
    collection.zoneId !== member.zoneId ||
    collection.deleted ||
    member.deleted
  )
    throw Error('invalid_collection_member');
  const payload: Payload = {
    kind: collectionMemberKind,
    from: collection.id,
    to: member.id,
    origin: 'manual',
    ...settings(input),
  };
  collectionRelation.parse(payload);
  return {
    type: 'tupa.relation' as const,
    source: collectionMemberKind + ':' + collection.id + ':' + member.id,
    payload,
  };
}

interface Display {
  id: string;
  /** Empty for a photo or a film without a title. */
  label: string;
  tags: string[];
  favorite: boolean;
  position?: number;
}
export interface CollectionMember extends Display {
  type: (typeof collectionTargets)[number];
  relationId: string;
  origin: 'manual' | 'import';
  additionalRelationIds: string[];
}
export interface Collection extends Display {
  members: CollectionMember[];
}

function compare(a: Display, b: Display) {
  return (
    Number(b.favorite) - Number(a.favorite) ||
    (a.position ?? Infinity) - (b.position ?? Infinity) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}
function presentation(payload: Payload) {
  const style = collectionAttributes.optional().safeParse(payload.collectionV1).data;
  return {
    tags: [...new Set(tags.optional().safeParse(payload.tags).data ?? [])],
    favorite: style?.favorite ?? false,
    ...(style?.position === undefined ? {} : { position: style.position }),
  };
}

// Consume one current envelope per record, including locally pending edits.
// A partial replica can omit either endpoint. Never expand a foreign zone.
export function collectionSnapshot(zoneId: string, snapshot: readonly CloudRecord[]): Collection[] {
  const records = new Map<string, CloudRecord>();
  const groups = new Map<string, Collection>();
  const edges: CloudRecord[] = [];
  for (const row of snapshot) {
    if (row.zoneId !== zoneId) continue;
    if (records.has(row.id)) throw Error('ambiguous_collection_snapshot');
    records.set(row.id, row);
    if (row.deleted) continue;
    if (row.type === 'tupa.collection') {
      const label = text.safeParse(row.payload.title).data;
      if (label)
        groups.set(row.id, { id: row.id, label, ...presentation(row.payload), members: [] });
    } else if (row.type === 'tupa.relation' && row.payload.kind === collectionMemberKind)
      edges.push(row);
  }
  const members = new Map<string, CollectionMember>();
  for (const edge of edges.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const link = collectionRelation.safeParse(edge.payload).data;
    if (!link) continue;
    const group = groups.get(link.from);
    const row = records.get(link.to);
    if (!group || !row || row.deleted) continue;
    const type = target.safeParse(row.type).data;
    if (!type) continue;
    const label =
      text.safeParse(type === 'tupa.place' ? row.payload.name : row.payload.title).data ?? '';
    if (!label && !untitled.has(type)) continue;
    const key = group.id + ':' + row.id;
    const existing = members.get(key);
    if (existing) {
      existing.additionalRelationIds.push(edge.id);
      continue;
    }
    const item: CollectionMember = {
      id: row.id,
      label,
      type,
      ...presentation(edge.payload),
      origin: link.origin,
      relationId: edge.id,
      additionalRelationIds: [],
    };
    group.members.push(item);
    members.set(key, item);
  }
  for (const group of groups.values()) group.members.sort(compare);
  return [...groups.values()].sort(compare);
}
