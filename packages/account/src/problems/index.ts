import { describeError, problemKey, type ProblemReport } from '@tupa/schemas/problems';
import { CloudError, type TupaClient } from '@tupa/sdk';
import { originals, type SourceMap } from './map';

/*
 * What breaks in a web app goes to the server of its owner and nowhere else. It waits in this browser
 * until someone is signed in and connected. Nothing in here may throw or ask again and again, or
 * a small fault would become a large one.
 */

const storageKey = 'tupa.problems';
/** Reports that wait. More of them say nothing new. */
const most = 20;
/** One request at a time for all tabs, and then a rest. */
const rest = 10 * 60_000;
const longRest = 60 * 60_000;
/** The server takes 16 KB. */
const room = 14_000;

interface Waiting {
  items: ProblemReport[];
  /** Nothing is sent before this. */
  next: number;
}

const read = (): Waiting => {
  try {
    const kept = JSON.parse(localStorage.getItem(storageKey) ?? '') as Waiting;
    if (Array.isArray(kept.items) && typeof kept.next === 'number') return kept;
  } catch {
    // Nothing waits yet, or the storage is refused.
  }
  return { items: [], next: 0 };
};
const write = (kept: Waiting) => {
  try {
    localStorage.setItem(storageKey, JSON.stringify(kept));
  } catch {
    // The storage is full. This problem is lost, and the app goes on.
  }
};

/** `Chrome 143, Mac`, and never the whole text that a browser says about itself. */
export function systemOf(agent: string) {
  const [, browser, version] =
    /(Edg|Firefox|FxiOS|CriOS|Chrome)\w*\/(\d+)/.exec(
      // Edge also calls itself Chrome.
      agent.replace(/Chrome\S+(?=.*Edg)/, ''),
    ) ??
    /()Version\/(\d+).*Safari/.exec(agent) ??
    [];
  const names: Record<string, string> = {
    Edg: 'Edge',
    FxiOS: 'Firefox',
    CriOS: 'Chrome',
    '': 'Safari',
  };
  const name = browser === undefined ? 'Browser' : (names[browser] ?? browser);
  const device = /iPhone|iPad|Android|Mac|Windows|Linux/.exec(agent)?.[0];
  return [version ? `${name} ${version}` : name, device].filter(Boolean).join(', ');
}

/** Nothing broke when a connection was lost, a request was called off or a person said no. */
const isOrdinary = (error: unknown) => {
  if (error instanceof CloudError) return true;
  const { name, message } = (error ?? {}) as { name?: unknown; message?: unknown };
  return (
    ['AbortError', 'NotAllowedError'].includes(String(name)) ||
    /^(Failed to fetch|Load failed|NetworkError|network error|Importing a module script failed|error loading dynamically|The network connection was lost|The Internet connection|ResizeObserver loop)/i.test(
      String(message),
    )
  );
};

interface Place {
  /** The path of the built file on this server. */
  file: string;
  line: number;
  column: number;
}
/** Only files of this server. The code of a browser extension is none of ours. */
export function placesOf(stack: string, origin: string): Place[] {
  return stack.split('\n').flatMap((line) => {
    const found = /(https?:\/\/[^\s()@]+?):(\d+):(\d+)\)?$/.exec(line.trim());
    if (!found || !URL.canParse(found[1]!)) return [];
    const { origin: from, pathname } = new URL(found[1]!);
    if (from !== origin || !/^\/[\w./-]+\.m?js$/.test(pathname)) return [];
    return [{ file: pathname, line: Number(found[2]), column: Number(found[3]) }];
  });
}

/** Each place in the code that people wrote, or in the built file when its map is gone. */
async function framesOf(places: Place[]) {
  const frames = places.map(({ file, line, column }) => `${file.slice(1)}:${line}:${column}`);
  await Promise.all(
    [...Map.groupBy(places.keys(), (i) => places[i]!.file)].map(async ([file, own]) => {
      try {
        const response = await fetch(`${file}.map`, { signal: AbortSignal.timeout(20_000) });
        if (!response.ok) return;
        const map = (await response.json()) as SourceMap;
        for (const [i, name] of originals(
          map,
          own.map((i) => places[i]!),
        ).entries())
          if (name && /^[\w@+./:-]{1,200}$/.test(name)) frames[own[i]!] = name;
      } catch {
        // Offline. The numbers of the built file still say where it was.
      }
    }),
  );
  return frames;
}

/** Heard by the window after a report has reached the server. */
export const problemsSent = 'tupa-problems-sent';

let client: TupaClient | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

/** What broke since the page opened. A fault in a loop is looked at once and then only counted. */
const known = new Map<string, Promise<ProblemReport | undefined>>();

async function look(error: unknown, kind: ProblemReport['kind']) {
  const places = placesOf(error instanceof Error ? (error.stack ?? '') : '', location.origin);
  // Without a place in our code it may be an extension, and nobody could find it.
  if (!places.length) return;
  const base = import.meta.env.BASE_URL.replaceAll('/', '');
  return {
    app: base || 'home',
    platform: 'web' as const,
    version:
      document.querySelector<HTMLMetaElement>('meta[name="tupa-version"]')?.content ??
      'development',
    system: systemOf(navigator.userAgent),
    kind,
    ...describeError(error),
    frames: await framesOf(places.slice(0, 8)),
    at: 0,
    count: 1,
  };
}

/** The browser says of a worker only where it broke and what it would write in the console. */
function fromEvent({ error, message, filename, lineno, colno }: ErrorEvent) {
  if (error instanceof Error) return error;
  const [, name = 'Error', words = message] =
    /^(?:Uncaught )?(\w*Error): (.*)$/s.exec(message) ?? [];
  const stack = `${name}\n    at ${filename}:${lineno}:${colno}`;
  return Object.assign(Error(words), { name, stack });
}

/**
 * Writes down an error that an app has caught itself, where a person was left without what they
 * wanted. What nobody caught comes here by itself.
 */
export function reportProblem(from: unknown, kind: ProblemReport['kind'] = 'error') {
  const error = from instanceof ErrorEvent ? fromEvent(from) : from;
  if (isOrdinary(error)) return;
  const at = Date.now();
  const key = `${kind} ${error instanceof Error ? error.stack : ''}`;
  if (!known.has(key) && known.size >= most) return;
  const report = known.get(key) ?? look(error, kind);
  known.set(key, report);
  void report.then((found) => found && keep({ ...found, at })).catch(() => {});
}

function keep(report: ProblemReport) {
  const kept = read();
  const same = kept.items.find((one) => problemKey(one) === problemKey(report));
  if (same) Object.assign(same, { ...report, count: Math.min(1000, same.count + 1) });
  else if (kept.items.length < most) kept.items.push(report);
  write(kept);
  plan();
}

/** Waits for the end of the rest, and at least a moment, because one fault often brings others. */
function plan() {
  if (!client || timer || !read().items.length) return;
  const wait = Math.max(3000, read().next - Date.now());
  timer = setTimeout(() => {
    timer = undefined;
    void navigator.locks?.request(storageKey, { ifAvailable: true }, (lock) => lock && send());
  }, wait);
}

async function send() {
  const kept = read();
  if (!client || !kept.items.length || kept.next > Date.now()) return plan();
  let size = 0;
  const items = kept.items.filter((one) => (size += JSON.stringify(one).length + 1) < room);
  // Before the request, so that a page that closes meanwhile does not ask again at once.
  write({ ...kept, next: Date.now() + longRest });
  try {
    await client.reportProblems(items);
    // The page that lists them may be open.
    dispatchEvent(new Event(problemsSent));
  } catch (error) {
    const waits =
      error instanceof CloudError
        ? [401, 429].includes(error.status) || error.status >= 500
        : error instanceof TypeError;
    // What the server does not take, it would refuse again. The rest waits for a better moment.
    if (waits) return;
  }
  // Something may have been added or counted meanwhile.
  const now = read();
  const sent = new Map(items.map((one) => [problemKey(one), one.count]));
  write({
    items: now.items.flatMap((one) => {
      const left = one.count - (sent.get(problemKey(one)) ?? 0);
      return left > 0 ? [{ ...one, count: left }] : [];
    }),
    next: Date.now() + rest,
  });
  plan();
}

/** Tells where to send what waits. `undefined` while nobody is signed in or there is no connection. */
export function sendProblemsTo(next: TupaClient | undefined) {
  client = next;
  if (next) return plan();
  clearTimeout(timer);
  timer = undefined;
}

// From the first moment, because an app breaks most easily while it opens.
if (typeof document !== 'undefined') {
  addEventListener('error', (event) => reportProblem(event));
  addEventListener('unhandledrejection', ({ reason }) => reportProblem(reason));
}
