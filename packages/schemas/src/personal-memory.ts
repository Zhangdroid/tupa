import { z } from 'zod';
import { uuid } from './index';
import { modelProfile } from './inference';

const binding = modelProfile.pick({ id: true, protocol: true, model: true, endpoint: true });
const scope = { zoneId: uuid, type: z.enum(['tupa.note', 'tupa.message']), model: binding };
export const memoryRuleInput = z.strictObject({
  ...scope,
  includeExisting: z.boolean(),
  confirm: z.literal(true),
});
export type MemoryRuleInput = z.infer<typeof memoryRuleInput>;
export const memoryRuleReceipt = z.strictObject({ id: uuid });
export const memoryRules = z.strictObject({
  items: z.array(
    z.strictObject({
      id: uuid,
      ...scope,
      includeExisting: z.boolean(),
      pending: z.int().nonnegative(),
      failed: z.int().nonnegative(),
      saved: z.int().nonnegative(),
    }),
  ),
});
export const memorySelection = z.strictObject({
  ruleId: uuid,
  after: uuid.optional(),
  limit: z.int().min(1).max(50).optional(),
});
export const extractedMemory = z.strictObject({
  claim: z.string().trim().min(1).max(512),
  quote: z.string().trim().min(1).max(512),
});
export const personalMemoryPage = z.strictObject({
  items: z.array(
    extractedMemory.extend({
      id: uuid,
      ruleId: uuid,
      ...scope,
      recordId: uuid,
      revision: uuid,
      savedAt: z.int(),
      origin: z.literal('ai'),
    }),
  ),
  next: uuid.optional(),
});
export type PersonalMemoryPage = z.infer<typeof personalMemoryPage>;
export type MemorySelection = z.infer<typeof memorySelection>;
export type MemoryRules = z.infer<typeof memoryRules>;
