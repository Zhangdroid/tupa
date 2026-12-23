import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { problemReport } from '@tupa/schemas/problems';
import type { DB } from '../core/platform';
import { keepProblems, serverReport } from '../core/problems';

/**
 * A crash leaves no time to wait for the database, so it lies in a file until the next start. Returns
 * once the last one is on the list.
 */
export async function watchCrashes(db: DB, file: string) {
  // This only listens. The process ends as it would without it.
  process.on('uncaughtExceptionMonitor', (error) => {
    try {
      writeFileSync(file, JSON.stringify(serverReport(error, undefined, 'crash')), { mode: 0o600 });
    } catch {
      // The disk may be what failed.
    }
  });
  if (!existsSync(file)) return;
  try {
    await keepProblems(db, [problemReport.parse(JSON.parse(readFileSync(file, 'utf8')))]);
  } catch {
    // A file that was cut off says nothing.
  }
  rmSync(file, { force: true });
}
