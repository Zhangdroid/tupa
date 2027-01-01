import { z } from 'zod';

/*
 * What Tupa writes down when something in it breaks. A report says where in the code, never what
 * someone was doing: no words of a person, no address, no key. Whoever makes one starts from a list of
 * what may be said, instead of taking out what may not.
 */

/** A place in the code of Tupa, such as `apps/trip/web/ui/plan/sight.tsx:120:8`, or a route. */
const frame = z.string().regex(/^[\w@$#<>()[\]{}.,:*+&?=/ -]{1,200}$/);
const short = z.string().regex(/^[\w.,+() -]{1,60}$/);

export const problemReport = z.strictObject({
  /** `server`, or the path of the app, such as `trip`. The app at the root is `home`. */
  app: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/),
  platform: z.enum(['web', 'ios', 'android', 'server']),
  /** The build it happened in. */
  version: short,
  /** The browser or system, such as `Chrome 143, Mac`. */
  system: short,
  /** `crash` when it ended the app, `hang` when it stopped answering. */
  kind: z.enum(['error', 'crash', 'hang']),
  /** What programmers call it, such as `TypeError`. */
  name: z.string().regex(/^[A-Za-z][\w.$ ()-]{0,79}$/),
  /** One of a few known sentences, or a code such as `zone_not_found`. */
  message: z
    .string()
    .regex(/^[\w ]{1,80}$/)
    .nullable(),
  /** Where it broke first, then what had called it. */
  frames: z.array(frame).max(20),
  /** Which file with names of functions belongs to it, where the platform has one. */
  build: z
    .string()
    .regex(/^[\w-]{1,64}$/)
    .optional(),
  at: z.int().nonnegative(),
  /** How often since the last report. */
  count: z.int().min(1).max(1000),
});
export type ProblemReport = z.infer<typeof problemReport>;

export const problemReports = z.strictObject({ items: z.array(problemReport).min(1).max(20) });

/** The same problem, counted. `report` is how it looked the last time. */
export const problem = z.strictObject({
  id: z.string().regex(/^[0-9a-f]{32}$/),
  report: problemReport.omit({ at: true, count: true }),
  firstAt: z.int(),
  lastAt: z.int(),
  count: z.int().positive(),
});
export type Problem = z.infer<typeof problem>;
export const problems = z.strictObject({ items: z.array(problem) });

const names =
  /^((Eval|Range|Reference|Syntax|Type|URI|Aggregate|Internal|Suppressed|Compile|Link|Runtime)?Error|(Quota|NotFound|NotSupported|InvalidState|Security|Data|DataClone|Constraint|Version|Unknown|Transaction|Encoding|Operation|NotReadable|Timeout|InvalidAccess|NoModificationAllowed|SQLite3)\w*)$/;

/** Sentences of the browser or the engine. What they quote may be personal, so only this much is kept. */
const sentences: [RegExp, string][] = [
  [/^Cannot (read|set) propert(y|ies) of (undefined|null)/, 'Cannot $1 properties of $3'],
  [/^(undefined|null) is not an object/, '$1 is not an object'],
  [/^can't access property .* is (undefined|null)$/s, 'Cannot read properties of $1'],
  [/ is (null|undefined)$/, 'is $1'],
  [/is not a function/, 'is not a function'],
  [/is not (iterable|a constructor|defined|extensible)/, 'is not $1'],
  [/before initialization/, 'used before initialization'],
  [/^Assignment to constant variable/, 'Assignment to constant variable'],
  [/^Maximum call stack size exceeded|^too much recursion/, 'Maximum call stack size exceeded'],
  [/^(Invalid time value|Invalid array length|Invalid string length)/, '$1'],
  [/JSON/, 'Invalid JSON'],
  [/^Minified React error #(\d+)/, 'React error $1'],
  [/(quota|QuotaExceeded)/i, 'Quota exceeded'],
  [/^(D1_ERROR|Network connection lost)/, '$1'],
];

/** Names an error without quoting it. */
export function describeError(error: unknown): Pick<ProblemReport, 'name' | 'message'> {
  const { name, message, code } = (error instanceof Object ? error : {}) as Record<string, unknown>;
  const known = typeof name === 'string' && names.test(name) ? name : 'Error';
  const words = typeof message === 'string' ? message : '';
  // Codes are written by us, with an underscore or in capitals. A word of a person has neither.
  if (/^[a-z]+(_[a-z0-9]+)+$/.test(words) && words.length <= 80)
    return { name: known, message: words };
  for (const [pattern, sentence] of sentences) {
    const found = pattern.exec(words);
    if (found)
      return { name: known, message: sentence.replaceAll(/\$(\d)/g, (_, i: string) => found[+i]!) };
  }
  const plain = typeof code === 'string' && /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/.test(code);
  return { name: known, message: plain && code.length <= 80 ? code : null };
}

/** What makes two reports the same problem. The version and the system may differ. */
export const problemKey = ({ app, platform, kind, name, message, frames, build }: ProblemReport) =>
  // Without a readable place the build is a part of it, because numbers mean something else in another.
  JSON.stringify([app, platform, kind, name, message, frames.slice(0, 5), build ?? null]);

const markers = { crash: 'stopped by itself', hang: 'stopped answering', error: 'had an error' };
/** The report as text: what its owner sees before sending it, and exactly what is sent. */
export function problemText({ report, count, firstAt, lastAt }: Omit<Problem, 'id'>) {
  const day = (time: number) => new Date(time).toISOString().slice(0, 10);
  return [
    `${report.app} (${report.platform}) ${markers[report.kind]}`,
    `${report.name}${report.message ? `: ${report.message}` : ''}`,
    '',
    ...report.frames.map((line) => `  ${line}`),
    ...(report.frames.length ? [''] : []),
    `Version: ${report.version}`,
    `System: ${report.system}`,
    ...(report.build ? [`Build: ${report.build}`] : []),
    `Times: ${count}, from ${day(firstAt)} to ${day(lastAt)}`,
  ].join('\n');
}
