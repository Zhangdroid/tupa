import { z } from 'zod';
import { hash, uuid } from './index';

// A reference identifies one projection. It conveys no authority on its own.
export const evidenceRef = z.strictObject({
  version: z.literal(1),
  zoneId: uuid,
  recordId: uuid,
  revision: uuid,
  kind: z.enum(['event.time', 'excerpt']),
  anchor: z.string().min(1).max(256),
  method: z.enum(['field', 'text', 'metadata', 'ocr', 'vision', 'transcribe']),
  digest: hash,
});
export type EvidenceRef = z.infer<typeof evidenceRef>;
export interface Evidence {
  ref: EvidenceRef;
  value: string;
}

const recordType = z.enum(['tupa.booking', 'tupa.event', 'tupa.reminder']);
const evidencePolicy = z.strictObject({
  kind: z.literal('event.time'),
  recordTypes: z
    .array(recordType)
    .min(1)
    .max(recordType.options.length)
    .refine((types) => new Set(types).size === types.length),
});
export type EvidencePolicy = z.infer<typeof evidencePolicy>;

const grant = z.strictObject({
  appId: z
    .string()
    .max(128)
    .regex(/^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)+$/),
  zoneId: uuid,
  allowMcp: z.boolean().default(false),
  expiresInDays: z.int().min(1).max(90).default(7),
});
const fixed = grant.extend({ sources: z.array(evidenceRef).min(1).max(20) });
const ongoing = grant.extend({ policy: evidencePolicy });
export const appGrantInput = z.union([fixed, ongoing]);
export const storedGrant = z.union([
  fixed.omit({ expiresInDays: true }),
  ongoing.omit({ expiresInDays: true }),
]);
export type StoredGrant = z.output<typeof storedGrant>;
export type AppGrantInput = z.input<typeof appGrantInput>;
export type AppGrant = StoredGrant & {
  id: string;
  createdAt: number;
  expiresAt: number;
};
