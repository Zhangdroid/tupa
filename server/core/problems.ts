import {
  describeError,
  problem,
  problemKey,
  type ProblemReport,
  problemReports,
  problems,
} from '@tupa/schemas/problems';
import { json, session } from '../api/request';
import type { CloudApp } from '../api/types';
import { rateLimit } from '../auth/credentials';
import { day, digest, requireThat, type DB, type Platform, type Statement } from './platform';

/** Written by the build. */
declare const __TUPA_VERSION__: string | undefined;
export const version = typeof __TUPA_VERSION__ === 'string' ? __TUPA_VERSION__ : 'development';

/** The list stays short enough to read, and a flood of reports can't fill the database. */
const most = 200;
const kept = 90 * day;

/** Counts the same problem together. The latest report shows how it looks now. */
export async function keepProblems(db: DB, reports: readonly ProblemReport[]) {
  const now = Date.now();
  const writes = await Promise.all(
    reports.map(async ({ at, count, ...report }): Promise<Statement> => {
      const id = (await digest(problemKey({ at, count, ...report }))).slice(0, 32);
      // A phone may have waited for days, and its clock may be wrong.
      const time = Math.min(now, Math.max(at, now - kept));
      return [
        `INSERT INTO problems(id,report,first,last,count) VALUES(?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET
           report=CASE WHEN excluded.last>=last THEN excluded.report ELSE report END,
           first=min(first,excluded.first),last=max(last,excluded.last),count=count+excluded.count`,
        id,
        JSON.stringify(report),
        time,
        time,
        count,
      ];
    }),
  );
  await db.batch([
    ...writes,
    [
      `DELETE FROM problems WHERE last<? OR id NOT IN
       (SELECT id FROM problems ORDER BY last DESC,id LIMIT ?)`,
      now - kept,
      most,
    ],
  ]);
}

/** Only names of functions and the file, because the folders of a machine may carry someone's name. */
function framesOf(error: unknown) {
  if (!(error instanceof Error) || !error.stack) return [];
  return error.stack
    .split('\n')
    .flatMap((line) => {
      const found = /^\s+at (?:(?:async )?([\w.$<>[\] ]+) \()?(\S*?)([\w.-]+:\d+:\d+)\)?$/.exec(
        line,
      );
      if (!found || found[2]!.startsWith('node:')) return [];
      return [found[1] ? `${found[1]} (${found[3]})` : found[3]!];
    })
    .slice(0, 11)
    .map((line) => line.slice(0, 200));
}

const agent = globalThis.navigator?.userAgent;
const system =
  agent === 'Cloudflare-Workers'
    ? 'Cloudflare Workers'
    : typeof process === 'object' && process.versions?.node
      ? `Node.js ${process.versions.node}`
      : 'Browser';

/** An error of the server itself. `route` is a pattern such as `GET /v1/records/:id`. */
export const serverReport = (
  error: unknown,
  route?: string,
  kind: ProblemReport['kind'] = 'error',
): ProblemReport => ({
  app: 'server',
  platform: 'server',
  version,
  system,
  kind,
  ...describeError(error),
  frames: [...framesOf(error), ...(route ? [route] : [])],
  at: Date.now(),
  count: 1,
});

interface Waiting {
  count: number;
  /** Not written again before this. */
  next: number;
}
const pause = 60_000;
const seen = new WeakMap<DB, Map<string, Waiting>>();

/**
 * Writes down an error of the server. A request that fails again and again costs one write a minute.
 * It never throws, because a problem with writing must not become the next problem.
 */
export async function keepServerProblem({ db }: Platform, error: unknown, route?: string) {
  try {
    const report = serverReport(error, route);
    const all = seen.get(db) ?? new Map<string, Waiting>();
    seen.set(db, all);
    const key = problemKey(report);
    const known = all.get(key) ?? { count: 0, next: 0 };
    known.count++;
    if (all.size < 100) all.set(key, known);
    if (known.next > report.at) return;
    const { count } = known;
    Object.assign(known, { count: 0, next: report.at + pause });
    await keepProblems(db, [{ ...report, count: Math.min(count, 1000) }]);
  } catch {
    // The log has the first one.
  }
}

/** Apps report what broke in them. Only the administrator reads it. */
export function problemRoutes(me: CloudApp, platform: Platform) {
  const { db } = platform;
  me.post('/problems', async (c) => {
    const p = c.get('principal');
    session(p);
    const { items } = problemReports.parse(await json(c));
    requireThat(items.every(({ platform: from, app }) => from !== 'server' && app !== 'server'));
    await rateLimit(platform, 'problems', p.user, 12);
    await keepProblems(db, items);
    return c.body(null, 204);
  });
  me.get('/problems', async (c) => {
    const p = c.get('principal');
    session(p);
    requireThat(p.admin, 403, 'admin_required');
    const rows = await db.all<{
      id: string;
      report: string;
      firstAt: number;
      lastAt: number;
      count: number;
    }>(
      'SELECT id,report,first AS firstAt,last AS lastAt,count FROM problems ORDER BY last DESC,id',
    );
    // One that a later version describes otherwise must not hide the rest.
    const items = rows.flatMap((row) => {
      const read = problem.safeParse({ ...row, report: JSON.parse(row.report) });
      return read.success ? [read.data] : [];
    });
    return c.json(problems.parse({ items }));
  });
  // It comes back when it happens again.
  me.delete('/problems/:id', async (c) => {
    const p = c.get('principal');
    session(p);
    requireThat(p.admin, 403, 'admin_required');
    await db.run('DELETE FROM problems WHERE id=?', c.req.param('id'));
    return c.body(null, 204);
  });
}
