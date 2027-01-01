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

export const reindexQuery = z.strictObject({
  limit: z
    .string()
    .regex(/^([1-9]|[1-4][0-9]|50)$/)
    .pipe(z.coerce.number<string>())
    .optional(),
  after: uuid.optional(),
  state: reindexJob.shape.state.optional(),
});
export type ReindexQuery = z.output<typeof reindexQuery>;
export const resumeReindex = z.strictObject({ expectedUpdatedAt: z.int().nonnegative() });
const count = z.int().nonnegative();
export const reindexPage = z.strictObject({
  version: z.literal(1),
  counts: z.strictObject({
    queued: count,
    running: count,
    succeeded: count,
    failed: count,
    cancelled: count,
  }),
  recordQueue: z.strictObject({ pending: count, failed: count }),
  items: z
    .array(
      reindexJob.extend({
        diagnostic: z.enum([
          'ready',
          'retry_wait',
          'running',
          'lease_expired',
          'attempts_exhausted',
          'finished',
          'cancelled',
        ]),
        retryAt: z.int().nonnegative().nullable(),
        canResume: z.boolean(),
      }),
    )
    .max(50),
  next: uuid.optional(),
});
export type ReindexPage = z.output<typeof reindexPage>;
