import { z } from 'zod';
import { uuid } from './index';
import { evidenceRef } from './evidence';

const target = z.strictObject({ zoneId: uuid, entityId: uuid });
export const referenceInput = target.extend({
  grantId: uuid,
  ref: evidenceRef,
  expectedTargetOp: uuid.optional(),
});
export const referenceQuery = target.extend({
  after: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(20).default(20),
});
export type ReferenceInput = z.infer<typeof referenceInput>;
export type ReferenceQuery = z.output<typeof referenceQuery>;
export const referencePage = z.object({
  items: z.array(z.object({ id: uuid, grantId: uuid, ref: evidenceRef, value: z.string() })),
  next: uuid.optional(),
});
export type ReferencePage = z.infer<typeof referencePage>;
