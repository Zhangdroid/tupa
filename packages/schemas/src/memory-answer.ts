import { z } from 'zod';
import { hash, uuid } from './index';
import { memoryEvidencePage } from './memory-review';

const text = z
  .string()
  .min(1)
  .max(2048)
  .refine((value) => value === value.trim());
export const memoryQuestion = z.strictObject({
  question: text,
  ids: z
    .array(uuid)
    .min(1)
    .max(20)
    .refine((items) => new Set(items).size === items.length),
});
export type MemoryQuestion = z.infer<typeof memoryQuestion>;

const statement = z.strictObject({
  id: uuid,
  fingerprint: hash,
  topic: text.max(256),
  claim: text,
  citations: z
    .array(hash)
    .min(1)
    .max(20)
    .refine((items) => new Set(items).size === items.length),
});
export const citedAnswer = z
  .strictObject({
    version: z.literal(1),
    state: z.literal('answered'),
    question: text,
    statements: z.array(statement).min(1).max(20),
    evidence: memoryEvidencePage.shape.items.min(1),
  })
  .refine(({ statements, evidence }) => {
    const ids = new Set(statements.map((row) => row.id));
    const cited = new Set(statements.flatMap((row) => row.citations));
    const digests = new Set(evidence.map((item) => item.ref.digest));
    return (
      ids.size === statements.length &&
      digests.size === evidence.length &&
      cited.size === digests.size &&
      evidence.every((item) => cited.has(item.ref.digest))
    );
  });
export type CitedAnswer = z.infer<typeof citedAnswer>;
export const memoryAnswer = z.discriminatedUnion('state', [
  citedAnswer,
  z.strictObject({
    version: z.literal(1),
    state: z.literal('abstained'),
    reason: z.enum([
      'invalid_selection',
      'unavailable',
      'pending',
      'conflict',
      'withdrawn',
      'superseded',
      'stale',
      'expired',
      'review_changed',
    ]),
  }),
]);
export type MemoryAnswer = z.infer<typeof memoryAnswer>;
