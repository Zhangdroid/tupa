import { digest, type DB, type Statement } from '../core/platform';
import type { ModelProfile } from '@tupa/schemas/inference';

export interface RecordJob {
  zone: string;
  id: string;
  op: string;
}

export async function checkpoint(
  db: DB,
  job: RecordJob,
  live: Statement,
  profile: ModelProfile,
  task: string,
  input: unknown,
) {
  // Hash the binary input separately to avoid another JSON copy of a large video frame.
  const data = (input as { data?: unknown })?.data;
  const key =
    typeof data === 'string' ? [(input as { mime: string }).mime, await digest(data)] : input;
  const step = await digest(
    JSON.stringify([
      1,
      job.op,
      profile.id,
      profile.protocol,
      profile.model,
      profile.endpoint,
      task,
      key,
    ]),
  );
  const [guard, ...params] = live;
  let reused = false;
  return {
    async read() {
      const [row] = await db.all<{ output: string }>(
        `SELECT output FROM background_steps WHERE zone=? AND id=? AND step=? AND EXISTS(${guard})`,
        job.zone,
        job.id,
        step,
        ...params,
      );
      if (!row) return;
      reused = true;
      return { output: JSON.parse(row.output) as unknown };
    },
    async save(output: unknown) {
      if (reused) return;
      const json = JSON.stringify(output);
      // A very large transcript must not make the indexing transaction exceed D1's row limit.
      if (new TextEncoder().encode(json).length > 1024 * 1024) return;
      await db.run(
        `INSERT OR IGNORE INTO background_steps(zone,id,step,output) SELECT ?,?,?,? WHERE EXISTS(${guard})`,
        job.zone,
        job.id,
        step,
        json,
        ...params,
      );
    },
  };
}
