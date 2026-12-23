/** Tupa has an app of its own for each. They look different, so a result of one says nothing about another. */
export const PLATFORMS = ['Web', 'iOS', 'Android'] as const;
export type Platform = (typeof PLATFORMS)[number];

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
  /** Only these were tested, such as by a workflow that starts simulators. */
  platforms?: Platform[];
  /**
   * What this run was about, such as `trip`, when it left out what its change cannot break. The other
   * results are then from earlier runs, and say so.
   */
  only?: string[];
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
  /** It did not run, and this is still the result of an earlier run. */
  kept?: { run: string; commit: string };
}
export interface Flow {
  /** Such as `trip/new-trip`. */
  id: string;
  name: string;
  platform: Platform;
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
  /** Without one it is a page in a browser. */
  platform?: Platform;
  app: string;
  name: string;
  /** Such as `phone` or `MacBook Air`. */
  size: string;
  scheme: 'light' | 'dark';
  picture: string;
  /** The run that has the picture, if it is an earlier one. */
  run?: string;
}

/** One run in the list of all of them, without what only its own page shows. */
export interface Summary extends Pick<
  Run,
  | 'id'
  | 'at'
  | 'seconds'
  | 'commit'
  | 'subject'
  | 'branch'
  | 'main'
  | 'clean'
  | 'where'
  | 'url'
  | 'platforms'
  | 'only'
> {
  checks: { passed: number; failed: number; skipped: number };
  flows: Pick<Flow, 'id' | 'platform' | 'passed' | 'cover'>[];
  lines?: { total: number; covered: number };
  screens: number;
  /** How many of them are of each platform. Older runs had pages in a browser only. */
  pictures?: Partial<Record<Platform, number>>;
  /** Earlier runs that have some of its pictures. */
  uses?: string[];
}

/** Whether a run says how a platform is doing, or all of Tupa without one. */
export const isAbout = ({ platforms }: Summary, platform?: Platform) =>
  platform ? !!platforms?.includes(platform) : !platforms;

export const picturesOf = ({ screens, pictures }: Summary, platform: Platform) =>
  pictures ? (pictures[platform] ?? 0) : platform === 'Web' ? screens : 0;

export const summaryOf = (run: Run): Summary => {
  const count = (result: Check['result']) =>
    run.checks.filter((check) => check.result === result).length;
  const sum = (key: 'lines' | 'covered') =>
    run.coverage.reduce((total, area) => total + area[key], 0);
  const { id, at, seconds, commit, subject, branch, main, clean, where, url, platforms, only } =
    run;
  const uses = [...new Set(run.screens.flatMap((screen) => screen.run ?? []))];
  const pictures: Summary['pictures'] = {};
  for (const { platform = 'Web' } of run.screens)
    pictures[platform] = (pictures[platform] ?? 0) + 1;
  return {
    ...{ id, at, seconds, commit, subject, branch, main, clean, where },
    ...(url && { url }),
    ...(platforms && { platforms }),
    ...(only && { only }),
    ...(uses.length && { uses }),
    checks: { passed: count('passed'), failed: count('failed'), skipped: count('skipped') },
    flows: run.flows.map(({ id, platform, passed, cover }) => ({ id, platform, passed, cover })),
    ...(run.coverage.length && { lines: { total: sum('lines'), covered: sum('covered') } }),
    screens: run.screens.length,
    pictures,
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
    ...[undefined, ...PLATFORMS].map((platform) =>
      newest(all, (one) => isAbout(one, platform) && one.checks.passed > 0),
    ),
    newest(all, ({ lines }) => !!lines),
    ...PLATFORMS.map((platform) => newest(all, (one) => picturesOf(one, platform) > 0)),
  ]);
  for (const { flows } of all)
    for (const { id, platform } of flows)
      needed.add(
        newest(all, (one) =>
          one.flows.some((flow) => flow.id === id && flow.platform === platform),
        ),
      );
  const newer = all.filter((one, i) => i < KEPT || needed.has(one));
  const used = new Set(newer.flatMap(({ uses = [] }) => uses));
  const kept = all.filter((one) => newer.includes(one) || used.has(one.id));
  return { kept, gone: all.filter((one) => !kept.includes(one)).map(({ id }) => id) };
};
