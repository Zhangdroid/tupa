import { z } from 'zod';
import { uuid } from './index';
import { businessTarget } from './business';
import { evidenceRef, revokeAppGrantsInput } from './evidence';

const target = z.strictObject({
  zoneId: uuid,
  entityId: uuid,
  appId: revokeAppGrantsInput.shape.appId.optional(),
  targetType: businessTarget.optional(),
});
export const referenceInput = target
  .extend({
    grantId: uuid,
    ref: evidenceRef,
    expectedTargetOp: uuid.optional(),
    confirm: z.literal(true).optional(),
  })
  .refine(({ appId, targetType, confirm, expectedTargetOp }) =>
    appId === undefined
      ? targetType === undefined && confirm === undefined
      : targetType !== undefined && confirm === true && expectedTargetOp !== undefined,
  );
export const referenceQuery = target
  .extend({
    after: uuid.optional(),
    limit: z.coerce.number().int().min(1).max(20).default(20),
  })
  .refine(({ appId, targetType }) => (appId === undefined) === (targetType === undefined));
export type ReferenceInput = z.infer<typeof referenceInput>;
export type ReferenceQuery = z.output<typeof referenceQuery>;
export const referencePage = z.object({
  items: z.array(z.object({ id: uuid, grantId: uuid, ref: evidenceRef, value: z.string() })),
  next: uuid.optional(),
});
export type ReferencePage = z.infer<typeof referencePage>;
