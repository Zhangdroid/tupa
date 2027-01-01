import { z } from 'zod';
import { duplicateCandidate, duplicateConfirmation } from './entities';
import { uuid } from './index';

const cursor = z
  .string()
  .max(140)
  .regex(/^(?:-|[0-9a-fA-F-]{36})\.[0-9a-fA-F-]{36}\.[a-f0-9]{64}$/);
export const duplicatePreviewInput = z.union([
  z.strictObject({
    ids: z
      .array(uuid)
      .min(2)
      .max(32)
      .refine((ids) => new Set(ids).size === ids.length),
  }),
  z.strictObject({ type: duplicateCandidate.shape.type, after: cursor.optional() }),
]);
const item = duplicateCandidate.extend({
  status: z.enum(['candidate', 'revoked', 'current', 'stale']),
  relationId: uuid.optional(),
  confirmation: duplicateConfirmation.omit({ confirm: true }).optional(),
});
export const duplicatePreview = z.strictObject({
  version: z.literal(1),
  zoneId: uuid,
  scanned: z.int().min(0).max(496),
  items: z.array(item).max(496),
  next: cursor.optional(),
});
export type DuplicatePreviewInput = z.input<typeof duplicatePreviewInput>;
export type DuplicatePreview = z.output<typeof duplicatePreview>;
