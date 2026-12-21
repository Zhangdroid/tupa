import { id, random, requireThat, type DB, type Statement } from '../core/platform';

const now = "CAST(unixepoch('subsec') * 1000 AS INTEGER)";
const active = "state IN ('queued','running')";
const attempts = 4;
const leaseDuration = 60000;
const summary = 'id,key,kind,state,scheduled,attempts,created AS createdAt,updated AS updatedAt';

interface Job {
  id: string;
  key: string;
  kind: string;
  state: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  scheduled: number;
  attempts: number;
  createdAt: number;
  updatedAt: number;
}
interface Claim extends Job {
  zone: string;
  cursor: string;
  lease: string;
}
export interface Step {
  // A checkpoint is persisted with this batch. No next checkpoint means done.
  next?: string;
  scheduled: number;
  // Every write must include the supplied transaction fence.
  writes: (fence: Statement) => Statement[];
}
export type Handler = (work: Omit<Claim, 'lease'>, renew: () => Promise<boolean>) => Promise<Step>;

export function queue(db: DB, kind: string) {
  async function find(zone: string, key: string) {
    return (
      await db.all<Job>(
        `SELECT ${summary} FROM jobs WHERE zone=? AND kind=? AND key=?`,
        zone,
        kind,
        key,
      )
    )[0];
  }
  async function submit(zone: string, key: string, singleton = false) {
    await db.run(
      `INSERT INTO jobs(id,zone,kind,key,singleton,state,created,updated)
      VALUES(?,?,?,?,?,'queued',${now},${now}) ON CONFLICT DO NOTHING`,
      id(),
      zone,
      kind,
      key,
      singleton ? 1 : null,
    );
    const job = await find(zone, key);
    requireThat(job, 409, 'job_in_progress');
    return job;
  }
  async function get(zone: string, jobId: string) {
    const [job] = await db.all<Job>(
      `SELECT ${summary} FROM jobs WHERE zone=? AND kind=? AND id=?`,
      zone,
      kind,
      jobId,
    );
    requireThat(job, 404, 'job_not_found');
    return job;
  }
  async function cancel(zone: string, jobId: string) {
    await db.run(
      `UPDATE jobs SET state='cancelled',lease=NULL,updated=max(updated+1,${now}) WHERE zone=? AND kind=? AND id=? AND ${active}`,
      zone,
      kind,
      jobId,
    );
    return get(zone, jobId);
  }
  async function run(handler: Handler, zone?: string) {
    // Atomic acquisition also reclaims abandoned work. A crashed handler
    // consumes an attempt, even when it never reached its catch block.
    const [claim] = await db.all<Claim>(
      `UPDATE jobs SET
        state=CASE WHEN attempts>=${attempts} THEN 'failed' ELSE 'running' END,
        lease=CASE WHEN attempts>=${attempts} THEN NULL ELSE ? END,
        attempts=min(${attempts},attempts+1),updated=max(updated+1,${now}),due=${now}+${leaseDuration}
       WHERE id=(SELECT j.id FROM jobs j JOIN zones z ON j.zone=z.id JOIN spaces s ON s.id=z.space
       JOIN users u ON u.id=s.owner AND u.deleting=0 WHERE j.kind=? AND ${active} AND j.due<=${now}
       ${zone ? 'AND j.zone=?' : ''} ORDER BY j.due,j.id LIMIT 1)
       RETURNING ${summary},zone,cursor,lease`,
      random(),
      kind,
      ...(zone ? [zone] : []),
    );
    if (!claim || claim.state === 'failed') return;
    const { lease, ...job } = claim;
    const owned = `id=? AND lease=? AND state='running' AND due>${now}`;
    const renew = async () =>
      (await db.run(
        `UPDATE jobs SET due=${now}+${leaseDuration},updated=max(updated+1,${now}) WHERE ${owned}`,
        job.id,
        lease,
      )) === 1;
    try {
      const step = await handler(job, renew);
      requireThat(Number.isSafeInteger(step.scheduled) && step.scheduled >= 0);
      requireThat(
        step.next === undefined || (step.next !== job.cursor && step.next.length <= 1024),
      );
      // Transfer to a unique writer inside the transaction. This prevents
      // cancel, expiry or a newer worker from committing stale effects, even
      // if the original lease expires halfway through the atomic batch.
      const writer = random();
      const fence: Statement = [
        "EXISTS(SELECT 1 FROM jobs WHERE id=? AND lease=? AND state='running')",
        job.id,
        writer,
      ];
      await db.batch([
        [`UPDATE jobs SET lease=? WHERE ${owned}`, writer, job.id, lease],
        ...step.writes(fence),
        [
          `UPDATE jobs SET state=?,lease=NULL,updated=max(updated+1,${now}),due=${now},scheduled=scheduled+?,cursor=?,
         attempts=CASE WHEN ?='queued' THEN 0 ELSE attempts END WHERE id=? AND lease=?`,
          step.next === undefined ? 'succeeded' : 'queued',
          step.scheduled,
          step.next ?? '',
          step.next === undefined ? 'succeeded' : 'queued',
          job.id,
          writer,
        ],
      ]);
    } catch {
      // Never persist exceptions, which can contain private inputs.
      await db.run(
        `UPDATE jobs SET state=?,lease=NULL,updated=max(updated+1,${now}),due=${now}+? WHERE ${owned}`,
        job.attempts >= attempts ? 'failed' : 'queued',
        30000 * 2 ** (job.attempts - 1),
        job.id,
        lease,
      );
    }
  }
  return { find, submit, get, cancel, run };
}
