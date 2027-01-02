import type { Statement } from '../core/platform';

// Append to the same UPDATE that claims the job. A separate count and claim
// could oversubscribe a small host when Cron and manual requests overlap.
// A deferred job has no lease. Worker crashes release capacity at lease expiry.
export function backgroundCapacity(max: number | undefined, now: number): Statement {
  if (max === undefined) return [''];
  return [
    ` AND (
       (SELECT count(*) FROM memory_jobs WHERE attempts<4 AND due>? AND lease IS NOT NULL) +
       (SELECT count(*) FROM personal_memories WHERE state='pending' AND due>? AND lease IS NOT NULL)
     ) < ?`,
    now,
    now,
    max,
  ];
}
