import { z } from 'zod';

const decimal = z.string().regex(/^(0|[1-9][0-9]{0,15})$/);
export const syncWatchQuery = z.strictObject({
  cursor: decimal.pipe(z.coerce.number<string>().int().nonnegative()).default(0),
  waitMs: decimal.pipe(z.coerce.number<string>().int().min(0).max(25000)).default(15000),
});
export const syncWatchResult = z.strictObject({ changed: z.boolean() });
export type SyncWatchQuery = Partial<z.output<typeof syncWatchQuery>>;
export type SyncWatchResult = z.infer<typeof syncWatchResult>;
