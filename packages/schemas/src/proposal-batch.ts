import { z } from 'zod';
import { uuid } from './index';
import { revokeAppGrantsInput } from './evidence';
import { proposalDetail, proposalSummary } from './proposals';

const maxBatch = 8;
const scope = revokeAppGrantsInput;
const selection = z
  .array(uuid)
  .min(1)
  .max(maxBatch)
  .refine((ids) => new Set(ids).size === ids.length);
export const proposalPreviewInput = scope.extend({ ids: selection });
export type ProposalPreviewInput = z.infer<typeof proposalPreviewInput>;
const decision = z.strictObject({
  id: uuid,
  action: z.enum(['approve', 'reject', 'undo']),
  expectedOp: uuid,
});
export const proposalReviewInput = scope.extend({
  items: z
    .array(decision)
    .min(1)
    .max(maxBatch)
    .refine((items) => new Set(items.map(({ id }) => id)).size === items.length),
});
export type ProposalReviewInput = z.infer<typeof proposalReviewInput>;
export const proposalPreview = z.strictObject({
  version: z.literal(1),
  items: z.array(proposalDetail).min(1).max(maxBatch),
});
export type ProposalPreview = z.infer<typeof proposalPreview>;
export const proposalReview = z.strictObject({
  version: z.literal(1),
  items: z.array(proposalSummary).min(1).max(maxBatch),
});
export type ProposalReview = z.infer<typeof proposalReview>;
