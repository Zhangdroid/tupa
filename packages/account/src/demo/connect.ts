import { matchLanguage } from '../languages';
import { preferences } from '../preferences';
import { demoAddress, type DemoAnswer, type DemoRequest } from './index';

let state: DemoAnswer | 'failed' | undefined;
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
    throw Error('demo_unavailable');
  const answer = (await response.json()) as DemoAnswer;
  show(answer);
  return answer;
}

let opening: Promise<void> | undefined;
/** Starts the server in this browser. Every page waits for it before it asks for anything. */
export const openDemo = (label: string) =>
  (opening ??= start(label).catch((error: unknown) => {
    show('failed');
    throw error;
  }));

async function start(label: string) {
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
