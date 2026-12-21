import { z } from 'zod';
import { hash, uuid } from './index';
import { evidenceRef, revokeAppGrantsInput } from './evidence';

export const memoryReviewScope = revokeAppGrantsInput.extend({
  origin: z
    .string()
    .max(2048)
    .refine((value) => URL.canParse(value) && new URL(value).origin === value),
  accountId: uuid,
  grantId: uuid,
});
export type MemoryReviewScope = z.infer<typeof memoryReviewScope>;

const sources = z
  .array(evidenceRef)
  .min(1)
  .max(20)
  .refine((items) => new Set(items.map((item) => item.digest)).size === items.length);
export const memoryClaim = z.string().trim().min(1).max(2048);
export const memoryCandidate = z.strictObject({
  topic: z.string().trim().min(1).max(256),
  claim: memoryClaim,
  sources,
  expiresAt: z.int().positive().optional(),
});
export type MemoryCandidate = z.infer<typeof memoryCandidate>;
export const memoryDecision = z.strictObject({
  id: uuid,
  action: z.enum(['confirm', 'correct']),
  confirm: z.literal(true),
  fingerprint: hash,
});
export type MemoryDecision = z.infer<typeof memoryDecision>;

// The reader must return the bounded, explicit selection in one response.
export const memoryEvidencePage = z.strictObject({
  version: z.literal(1),
  items: z.array(z.strictObject({ ref: evidenceRef, value: z.string() })).max(20),
});
