/** What scripts/verify/report.mjs writes, and the site shows. */
export interface Run {
  id: string;
  at: string;
  seconds: number;
  commit: string;
  subject: string;
  branch: string;
  /** Made from a commit of main without further changes. Only these say how Tupa is doing. */
  main: boolean;
  clean: boolean;
  where: 'github' | 'computer';
  url?: string;
  checks: Check[];
  flows: Flow[];
  coverage: Area[];
  screens: Screen[];
}
export interface Check {
  name: string;
  result: 'passed' | 'failed' | 'skipped';
  seconds?: number;
  reason?: string;
}
export interface Flow {
  /** Such as `trip/new-trip`. */
  id: string;
  name: string;
  platform: string;
  passed: boolean;
  film: string;
  cover: string;
  /** `at` is the second of the film in which the step begins. */
  steps: { label: string; at: number; error?: string }[];
}
export interface Area {
  area: string;
  files: number;
  lines: number;
  covered: number;
}
export interface Screen {
  app: string;
  name: string;
  size: string;
  scheme: 'light' | 'dark';
  picture: string;
}

/** One run in the list of all of them, without what only its own page shows. */
export interface Summary extends Pick<
  Run,
  'id' | 'at' | 'seconds' | 'commit' | 'subject' | 'branch' | 'main' | 'clean' | 'where' | 'url'
> {
  checks: { passed: number; failed: number; skipped: number };
  flows: Pick<Flow, 'id' | 'platform' | 'passed' | 'cover'>[];
  lines?: { total: number; covered: number };
  screens: number;
}

export const summaryOf = (run: Run): Summary => {
  const count = (result: Check['result']) =>
    run.checks.filter((check) => check.result === result).length;
  const sum = (key: 'lines' | 'covered') =>
    run.coverage.reduce((total, area) => total + area[key], 0);
  const { id, at, seconds, commit, subject, branch, main, clean, where, url } = run;
  return {
    ...{ id, at, seconds, commit, subject, branch, main, clean, where },
    ...(url && { url }),
    checks: { passed: count('passed'), failed: count('failed'), skipped: count('skipped') },
    flows: run.flows.map(({ id, platform, passed, cover }) => ({ id, platform, passed, cover })),
    ...(run.coverage.length && { lines: { total: sum('lines'), covered: sum('covered') } }),
    screens: run.screens.length,
  };
};

export const hasFailed = ({ checks, flows }: Summary) =>
  checks.failed > 0 || flows.some(({ passed }) => !passed);

/**
 * The newest run that has something, from main if there is one. A run of unfinished work must not
 * say how Tupa is doing.
 */
export const newest = (runs: Summary[], has: (run: Summary) => boolean) =>
  runs.find((run) => run.main && has(run)) ?? runs.find(has);

/** How many runs are kept, besides those that are the newest for something. */
const KEPT = 40;

/** Adds a run to the list, and says which older ones nobody needs any more. */
export const addRun = (runs: Summary[], run: Summary) => {
  const all = [run, ...runs.filter(({ id }) => id !== run.id)].toSorted((a, b) =>
    b.at.localeCompare(a.at),
  );
  const needed = new Set<Summary | undefined>([
    newest(all, ({ checks }) => checks.passed > 0),
    newest(all, ({ lines }) => !!lines),
    newest(all, ({ screens }) => screens > 0),
  ]);
  for (const { flows } of all)
    for (const { id, platform } of flows)
      needed.add(
        newest(all, (one) =>
          one.flows.some((flow) => flow.id === id && flow.platform === platform),
        ),
      );
  const kept = all.filter((one, i) => i < KEPT || needed.has(one));
  return { kept, gone: all.filter((one) => !kept.includes(one)).map(({ id }) => id) };
};
