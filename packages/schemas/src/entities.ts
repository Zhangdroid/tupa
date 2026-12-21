import { businessEndpoints } from './business';
import { collectionMemberKind, collectionTargets } from './collections';
import { z } from 'zod';
import type { CloudRecord, Payload } from './index';
import type { Evidence, EvidenceRef } from './evidence';

const name = z.string().trim().min(1).max(1024);
const common = { aliases: z.array(name).optional() };
export const profiles = {
  person: z.looseObject({ ...common, givenName: name.optional(), familyName: name.optional() }),
  organization: z.looseObject({ ...common, legalName: name.optional() }),
  place: z.looseObject({ ...common, address: name.optional() }),
  event: z.looseObject({ ...common, description: name.optional() }),
};

type EntityName = keyof typeof profiles;
export type EntityKind = `tupa.${EntityName}`;
export type EntityProfile<K extends EntityName> = z.input<(typeof profiles)[K]>;

const entities = [
  'tupa.person',
  'tupa.organization',
  'tupa.place',
  'tupa.event',
] satisfies EntityKind[];
export const duplicateKind = 'tupa.entity.v1.duplicate';
export const duplicateCandidate = z.strictObject({
  id: z.uuidv7(),
  type: z.enum(entities),
  revision: z.uuidv7(),
  otherId: z.uuidv7(),
  otherRevision: z.uuidv7(),
  basis: z.enum(['name', 'alias']),
});
export const duplicateConfirmation = duplicateCandidate
  .pick({ revision: true, otherId: true, otherRevision: true })
  .extend({ confirm: z.literal(true) });
export type DuplicateCandidate = z.infer<typeof duplicateCandidate>;
export type DuplicateConfirmation = z.infer<typeof duplicateConfirmation>;

export function normalizedEntityName(value: string) {
  return value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
}

// Names and aliases are review hints only. Keep punctuation, word order and accents.
export function entityMatcher(primary: string, aliases: string[]) {
  const key = normalizedEntityName(primary);
  const names = new Set([key, ...aliases.map(normalizedEntityName)]);
  names.delete('');
  return (other: string, alternatives: string[]): DuplicateCandidate['basis'] | undefined => {
    const next = normalizedEntityName(other);
    if (next && next === key) return 'name';
    if (names.has(next) || alternatives.some((alias) => names.has(normalizedEntityName(alias))))
      return 'alias';
    return undefined;
  };
}
// An empty source list accepts any non-relation record, including an app extension.
const endpoints: Record<string, [string[], string[]]> = {
  ...businessEndpoints,
  [collectionMemberKind]: [['tupa.collection'], [...collectionTargets]],
  'tupa.entity.v1.mentions': [[], entities],
  'tupa.entity.v1.attendee': [['tupa.event'], ['tupa.person']],
  'tupa.entity.v1.venue': [['tupa.event'], ['tupa.place']],
  'tupa.entity.v1.organizer': [['tupa.event'], ['tupa.person', 'tupa.organization']],
  'tupa.entity.v1.member': [['tupa.person'], ['tupa.organization']],
  'tupa.entity.v1.identity': [['tupa.contact'], ['tupa.person']],
};
export function validEndpoints(kind: string, from: string, to: string) {
  if (!kind.trim().startsWith('tupa.entity.v1.')) return true;
  if (kind === duplicateKind) return from === to && entities.some((type) => type === from);
  const rule = endpoints[kind];
  return (
    !!rule &&
    from !== 'tupa.relation' &&
    (!rule[0].length || rule[0].includes(from)) &&
    rule[1].includes(to)
  );
}

type Endpoint = Pick<CloudRecord, 'id' | 'zoneId' | 'type'>;
const attribution = z.discriminatedUnion('origin', [
  z.object({ origin: z.enum(['manual', 'import']), evidence: name.optional() }),
  z.object({ origin: z.literal('ai'), confidence: z.number().min(0).max(1), evidence: name }),
]);

export function entityLink(
  kind: 'mentions' | 'attendee' | 'venue' | 'organizer' | 'member' | 'identity',
  from: Endpoint,
  to: Endpoint,
  provenance: z.input<typeof attribution>,
): Payload {
  const name = 'tupa.entity.v1.' + kind;
  if (from.zoneId !== to.zoneId || from.id === to.id || !validEndpoints(name, from.type, to.type))
    throw Error('invalid_entity_endpoints');
  const claim = attribution.parse(provenance);
  const link: Payload = { from: from.id, to: to.id, kind: name, origin: claim.origin };
  if (claim.evidence) link.evidence = claim.evidence;
  if (claim.origin === 'ai') link.confidence = claim.confidence;
  return link;
}

// Resolve on each use. Never append a grant, source reference or value to a shared record.
export async function resolveEvidence(
  ref: EvidenceRef,
  read: (page?: { after: string }) => Promise<{ items: Evidence[]; next?: string }>,
): Promise<string | undefined> {
  let page = await read();
  let after = '';
  for (;;) {
    const match = page.items.find(
      ({ ref: live }) =>
        live.version === ref.version &&
        live.zoneId === ref.zoneId &&
        live.recordId === ref.recordId &&
        live.revision === ref.revision &&
        live.digest === ref.digest &&
        live.anchor === ref.anchor &&
        live.method === ref.method &&
        live.kind === ref.kind,
    );
    if (match || !page.next) return match?.value;
    // Ongoing grants paginate in ascending record ID order.
    if (page.next <= after) throw Error('invalid_evidence_cursor');
    if (page.next >= ref.recordId) return;
    after = page.next;
    page = await read({ after });
  }
}
