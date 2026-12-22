import { z } from 'zod';
import { kind, uuid } from './index';

/** One line a person can read before they agree. Never put an internal ID in it. */
export const changeItem = z.strictObject({
  action: z.enum(['create', 'update', 'remove']),
  type: kind,
  title: z.string(),
  detail: z.string().optional(),
});
export type ChangeItem = z.infer<typeof changeItem>;

/** Several edits an assistant suggests. All of them are saved together, and undone together. */
export const changeSet = z.strictObject({
  id: uuid,
  app: z.string(),
  // The space it writes to. For a new trip the space exists once the set is applied.
  zoneId: uuid,
  status: z.enum(['proposed', 'applied', 'dismissed', 'undone', 'expired']),
  title: z.string(),
  // Empty after a set was dismissed, because the owner refused its content.
  items: z.array(changeItem),
  // What the AI client that suggested it calls itself. Nobody has checked it.
  clientName: z.string().optional(),
  createdAt: z.int(),
  expiresAt: z.int(),
});
export type ChangeSet = z.infer<typeof changeSet>;
export const changeSetResult = z.strictObject({ changeSet });

export const changeSetQuery = z.strictObject({
  before: uuid.optional(),
  limit: z
    .string()
    .regex(/^[1-9]\d?$/)
    .pipe(z.coerce.number<string>().max(50))
    .optional(),
});
export const changeSetPage = z.strictObject({
  items: z.array(changeSet).max(50),
  next: uuid.optional(),
});
export type ChangeSetPage = z.infer<typeof changeSetPage>;
