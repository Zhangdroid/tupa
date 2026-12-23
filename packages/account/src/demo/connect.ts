import { matchLanguage } from '../languages';
import { preferences } from '../preferences';
import { demoAddress, type DemoAnswer, type DemoRequest } from './index';
import { askStandIn } from './stand-in';

/** Why no server started. It stands on the page, because a phone has no console to look at. */
interface Failure {
  reason: string;
}
let state: DemoAnswer | Failure | undefined;
const listeners = new Set<() => void>();
export const demoState = {
  get: () => state,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};
const show = (next: typeof state) => {
  state = next;
  for (const listener of listeners) listener();
};

/** Asks the part of the server that only the demo has. */
export async function askDemo(request: DemoRequest) {
  const response = await fetch(demoAddress, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  // The files of the site answer too, when no server runs in this browser.
  if (!response.ok || !/json/.test(response.headers.get('Content-Type') ?? ''))
    throw Error(`${response.status} ${(await response.text()).slice(0, 200)}`);
  const answer = (await response.json()) as DemoAnswer;
  show(answer);
  return answer;
}

let opening: Promise<void> | undefined;
/** Starts the server in this browser. Every page waits for it before it asks for anything. */
export const openDemo = (label: string) =>
  (opening ??= start(label).then(
    () => void again(false),
    (error: unknown) => {
      console.error(error);
      // A second try helps against whatever was wrong only for a moment.
      if (again(true)) return new Promise<void>(() => location.reload());
      const reason = error instanceof Error ? error.message : String(error);
      show({ reason });
      throw error;
    },
  ));

/** Whether the page may load again after a failure, which it may once. A success allows it anew. */
function again(hasFailed: boolean) {
  const name = 'tupa.demo.again';
  try {
    const isAllowed = hasFailed && !sessionStorage.getItem(name);
    if (isAllowed) sessionStorage.setItem(name, '1');
    else sessionStorage.removeItem(name);
    return isAllowed;
  } catch {
    return false;
  }
}

declare global {
  /** The worker that stands in for a service worker. The first lines of the page may have started it. */
  var tupaDemoServer: Worker | undefined;
}

let isStandIn = false;
/** Whether the server runs in a worker of the page. The other workers of the page ask it too. */
export const hasStandIn = () => isStandIn;

const within = <Result>(work: Promise<Result>, seconds: number) =>
  Promise.race([
    work,
    new Promise<never>((_, late) => setTimeout(() => late(Error('demo_late')), seconds * 1000)),
  ]);

async function start(label: string) {
  try {
    if (globalThis.tupaDemoServer || !('serviceWorker' in navigator))
      throw Error('no_service_worker');
    await within(takeIn(), 15);
  } catch {
    const worker = (globalThis.tupaDemoServer ??= new Worker('/sw.js'));
    isStandIn = true;
    // A page that the browser puts aside would keep the server from the next one.
    addEventListener('pagehide', () => worker.terminate());
    addEventListener('pageshow', ({ persisted }) => persisted && location.reload());
    const broken = new Promise<never>((_, failed) => {
      // Without a message the file itself could not be loaded. Other errors have an answer of their own.
      worker.onerror = ({ message }) => message || failed(Error('worker_not_loaded'));
    });
    await within(Promise.race([askStandIn(), broken]), 45);
  }
  const { people } = await askDemo({
    do: 'open',
    locale: preferences.values.language ?? matchLanguage(navigator.languages),
    app: import.meta.env.BASE_URL,
    label,
    settings: { ...preferences.values },
    isNewPhone: /^\/pair\/?$/.test(location.pathname),
    now: Date.now(),
  });
  void forgetOthers(people);
}

/** Lets the service worker answer this page. */
async function takeIn() {
  const { serviceWorker } = navigator;
  const taken = new Promise<void>((done) => {
    if (serviceWorker.controller) return done();
    serviceWorker.addEventListener('controllerchange', () => done(), { once: true });
  });
  await serviceWorker.register('/sw.js', { updateViaCache: 'none' });
  const { active } = await serviceWorker.ready;
  // A page that was loaded past the worker, as a forced reload does, is taken in when it asks.
  if (!serviceWorker.controller) active?.postMessage('take');
  await taken;
}

/** Every day brings a new person with new examples. The copies of the earlier ones are of no use. */
async function forgetOthers(people: string[]) {
  const isLeft = (name: string) =>
    name.startsWith('tupa.') && !people.some((id) => name.endsWith(`.${id}`));
  const root = await navigator.storage?.getDirectory?.().catch(() => undefined);
  const names: string[] = [];
  if (root) for await (const name of root.keys()) if (isLeft(name)) names.push(name);
  // One that a tab still uses is left for the next visit.
  for (const name of names) await root!.removeEntry(name, { recursive: true }).catch(() => {});
}
