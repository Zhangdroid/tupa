import { z } from 'zod';
import { hash, uuid } from './index';

// Only the server defines projection anchors. A policy chooses a kind and a
// nonempty subset of its record types, never a payload path or a predicate.
export const evidencePolicies = [
  {
    kind: 'event.time',
    recordTypes: ['tupa.booking', 'tupa.event', 'tupa.reminder'],
    anchor: 'event.start',
    format: 'utc',
  },
  { kind: 'place.name', recordTypes: ['tupa.place'], anchor: 'payload.name', format: 'text' },
  { kind: 'book.title', recordTypes: ['tupa.book'], anchor: 'payload.title', format: 'text' },
  { kind: 'task.done', recordTypes: ['tupa.task'], anchor: 'payload.done', format: 'boolean' },
] as const;
export type EvidencePolicyDescriptor = (typeof evidencePolicies)[number];

// A reference identifies one projection. It conveys no authority on its own.
export const evidenceRef = z.strictObject({
  version: z.literal(1),
  zoneId: uuid,
  recordId: uuid,
  revision: uuid,
  kind: z.enum(['excerpt', ...evidencePolicies.map(({ kind }) => kind)] as const),
  anchor: z.string().min(1).max(256),
  method: z.enum(['field', 'text', 'metadata', 'ocr', 'vision', 'transcribe']),
  digest: hash,
});
export type EvidenceRef = z.infer<typeof evidenceRef>;
export interface Evidence {
  ref: EvidenceRef;
  value: string;
}

function policySchema({ kind, recordTypes }: EvidencePolicyDescriptor) {
  return z.strictObject({
    kind: z.literal(kind),
    recordTypes: z
      .array(z.enum(recordTypes))
      .min(1)
      .max(recordTypes.length)
      .refine((types) => new Set(types).size === types.length),
  });
}
const [time, ...fields] = evidencePolicies;
export const evidencePolicy = z.discriminatedUnion('kind', [
  policySchema(time),
  ...fields.map(policySchema),
]);
export type EvidencePolicy = z.infer<typeof evidencePolicy>;

export const appGrantPreviewInput = z.strictObject({
  zoneId: uuid,
  policy: evidencePolicy,
  limit: z.int().min(1).max(20).default(20),
  after: uuid.optional(),
});
export type AppGrantPreviewInput = z.input<typeof appGrantPreviewInput>;

const grant = z.strictObject({
  appId: z
    .string()
    .max(128)
    .regex(/^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)+$/),
  zoneId: uuid,
  allowMcp: z.boolean().default(false),
  expiresInDays: z.int().min(1).max(90).default(7),
});
export const revokeAppGrantsInput = grant.pick({ appId: true, zoneId: true });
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
