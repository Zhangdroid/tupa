import { z } from 'zod';
import { hash, uuid } from './index';
import { memoryCandidate, memoryEvidencePage } from './memory-review';

const fact = memoryEvidencePage.shape.items.element
  .extend({
    basis: z.enum(['field', 'extraction']),
  })
  .refine(({ ref, basis }) => basis === (ref.method === 'field' ? 'field' : 'extraction'));
const interpretation = z.strictObject({
  id: uuid,
  topic: memoryCandidate.shape.topic,
  claim: memoryCandidate.shape.claim,
  origin: z.enum(['inference', 'correction']),
  replaces: uuid.optional(),
  expiresAt: memoryCandidate.shape.expiresAt,
  sources: z
    .array(hash)
    .min(1)
    .max(20)
    .refine((items) => new Set(items).size === items.length),
  conflicts: z.array(uuid),
});
const confirmed = interpretation.extend({ disposition: z.enum(['eligible', 'conflict']) });
const pending = interpretation.extend({
  disposition: z.enum(['awaiting_confirmation', 'conflict']),
});
const hidden = z.strictObject({
  id: uuid,
  state: z.enum(['stale', 'unavailable', 'expired', 'withdrawn', 'superseded']),
});

// A presentation snapshot only. Validation cannot substitute for a live review.
export const memoryLayers = z
  .strictObject({
    version: z.literal(1),
    facts: z.array(fact).max(20),
    confirmed: z.array(confirmed),
    pending: z.array(pending),
    hidden: z.array(hidden),
  })
  .refine(({ facts, confirmed, pending, hidden }) => {
    const visible = [...confirmed, ...pending];
    const ids = new Set([...visible, ...hidden].map((row) => row.id));
    const cited = new Set(visible.flatMap((row) => row.sources));
    const digests = new Set(facts.map((item) => item.ref.digest));
    if (
      ids.size !== visible.length + hidden.length ||
      digests.size !== facts.length ||
      digests.size !== cited.size ||
      !facts.every((item) => cited.has(item.ref.digest))
    )
      return false;
    return visible.every((row) => {
      if ((row.origin === 'correction') !== !!row.replaces || row.replaces === row.id) return false;
      const conflicts = new Set(
        visible
          .filter((other) => other.topic === row.topic && other.claim !== row.claim)
          .map((other) => other.id),
      );
      return (
        (row.disposition === 'conflict') === conflicts.size > 0 &&
        row.conflicts.length === conflicts.size &&
        row.conflicts.every((id) => conflicts.delete(id))
      );
    });
  });
export type MemoryLayers = z.infer<typeof memoryLayers>;
