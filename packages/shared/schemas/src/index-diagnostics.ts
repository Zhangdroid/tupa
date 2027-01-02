import { z } from 'zod';
import { uuid } from './index';
import { reindexQuery } from './reindex';

export const indexRecordQuery = reindexQuery.pick({ after: true, limit: true }).extend({
  recordId: uuid.optional(),
  state: z.enum(['failed', 'pending', 'partial']).optional(),
});
export type IndexRecordQuery = z.output<typeof indexRecordQuery>;

export const indexIssue = z.enum([
  'media',
  'embedding',
  'media_and_embedding',
  'budget',
  'indexing',
  'large_asset',
  'field_limit',
  'document_limit',
  'ocr_limit',
  'ocr_unavailable',
  'no_text',
  'unreadable_document',
]);
const retryTarget = z.strictObject({
  id: uuid,
  revision: uuid,
  expectedDue: z.int().nonnegative(),
});
export const indexRecordRetry = z.strictObject({
  zoneId: uuid,
  items: z
    .array(retryTarget)
    .min(1)
    .max(20)
    .refine((items) => new Set(items.map((r) => r.id)).size === items.length),
});
export type IndexRecordRetry = z.input<typeof indexRecordRetry>;
export const indexRetryReceipt = z.strictObject({
  version: z.literal(1),
  queued: z.int().min(1).max(20),
});
export const indexRecordPage = z.strictObject({
  version: z.literal(1),
  zoneId: uuid,
  items: z
    .array(
      z.strictObject({
        id: uuid,
        revision: uuid,
        state: z.enum(['failed', 'pending', 'partial', 'indexed', 'missing']),
        diagnostic: z.enum([
          'ready',
          'running',
          'retry_wait',
          'lease_expired',
          'attempts_exhausted',
          'partial',
          'indexed',
          'missing',
        ]),
        attempts: z.int().nonnegative(),
        issue: indexIssue.nullable(),
        retryAt: z.int().nonnegative().nullable(),
        expectedDue: z.int().nonnegative().nullable(),
      }),
    )
    .max(50),
  next: uuid.optional(),
});
export type IndexRecordPage = z.output<typeof indexRecordPage>;
