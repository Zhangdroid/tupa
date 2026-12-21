import { z } from 'zod';
import { uuid } from './index';

export const submitReindex = z.strictObject({ key: uuid });
export const reindexJob = z.strictObject({
  id: uuid,
  key: uuid,
  kind: z.literal('memory.reindex'),
  state: z.enum(['queued', 'running', 'succeeded', 'failed', 'cancelled']),
  scheduled: z.int().nonnegative(),
  attempts: z.int().nonnegative(),
  createdAt: z.int().nonnegative(),
  updatedAt: z.int().nonnegative(),
});
export type ReindexJob = z.output<typeof reindexJob>;
