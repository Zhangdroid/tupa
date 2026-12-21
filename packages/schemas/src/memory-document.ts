import { z } from 'zod';
import { uuid } from './index';
import { evidencePolicies } from './evidence';
import { memoryCandidate, memoryReviewScope } from './memory-review';

// One explicit selection, no bearer, value, URI to dereference or access decision.
export const memoryProvenance = z
  .strictObject({
    version: z.literal(1),
    scope: memoryReviewScope,
    sources: memoryCandidate.shape.sources,
  })
  .refine(({ scope, sources }) => {
    if (!URL.canParse(scope.origin)) return false;
    const origin = new URL(scope.origin);
    if (
      origin.protocol !== 'https:' &&
      !(
        origin.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)
      )
    )
      return false;
    return sources.every((ref) => {
      if (ref.zoneId !== scope.zoneId) return false;
      if (ref.kind === 'excerpt') return true;
      const descriptor = evidencePolicies.find((item) => item.kind === ref.kind);
      return (
        descriptor?.anchor === ref.anchor &&
        (ref.method === 'field' || (ref.kind === 'event.time' && ref.method === 'text'))
      );
    });
  });
export type MemoryProvenance = z.output<typeof memoryProvenance>;

// Lineage is descriptive. Imported contents cannot imply consent, replace a
// previous decision or assert a fact. The owner must review a fresh proposal.
export const memoryDocument = z
  .strictObject({
    version: z.literal(1),
    id: uuid,
    createdAt: z.int().positive(),
    topic: memoryCandidate.shape.topic,
    claim: memoryCandidate.shape.claim,
    expiresAt: memoryCandidate.shape.expiresAt,
    lineage: z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('inference') }),
      z.strictObject({ kind: z.literal('correction'), previous: uuid }),
      z.strictObject({ kind: z.literal('restaged'), previous: uuid }),
    ]),
    provenance: memoryProvenance,
  })
  .refine(
    ({ id, lineage, createdAt, expiresAt }) =>
      (!('previous' in lineage) || lineage.previous !== id) &&
      (expiresAt === undefined || expiresAt > createdAt),
  );
export type MemoryDocument = z.output<typeof memoryDocument>;
