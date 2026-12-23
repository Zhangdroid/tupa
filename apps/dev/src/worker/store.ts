/*
 * What the App Store sells, for the list on tupa.one/apps. The Worker looks every hour, and
 * scripts/ops/app-status.mjs uses the same rules when an app changes in the repository.
 */

/** The search of the store sometimes misses an app for a while. After this long it is really gone. */
const PATIENCE = 24 * 60 * 60 * 1000;

export interface Sold {
  version: string;
  url: string;
  /** Since when the store misses it. */
  missing?: string;
}
export interface Next {
  version: string;
  state: string;
}
/** An iPhone app: its ID and version in the repository, what is for sale and what comes next. */
export interface Phone {
  bundle: string;
  version?: string;
  store: Sold | null;
  next: Next | null;
}
export interface Status {
  checkedAt: string;
  apps: Record<string, { ios?: Phone | null; android?: unknown }>;
}
type Look = (bundle: string) => Promise<Sold | null>;

/** Above zero when `a` is the newer version. */
export const compare = (a: string, b: string) => {
  const [x = [], y = []] = [a, b].map((version) => version.split('.').map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++)
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};

/** The version for sale, or null. Throws when the store gives no answer. */
export async function lookUp(bundle: string, send: typeof fetch = fetch): Promise<Sold | null> {
  // Apple keeps answers to the same address for hours, so an address without the time can still name
  // the version before.
  const answer = await send(
    `https://itunes.apple.com/lookup?bundleId=${encodeURIComponent(bundle)}&country=us&t=${Date.now()}`,
    { signal: AbortSignal.timeout(20_000) },
  );
  if (!answer.ok) throw Error(`The App Store answers ${answer.status}`);
  const { results } = (await answer.json()) as {
    results?: { bundleId: string; version: string; trackId: number }[];
  };
  if (!Array.isArray(results)) throw Error('The App Store answers in another form');
  const app = results.find(({ bundleId }) => bundleId === bundle);
  if (!app) return null;
  if (!/^[\d.]+$/.test(app.version) || !Number.isInteger(app.trackId))
    throw Error('The App Store answers in another form');
  // Without a country, so that everyone gets their own store.
  return { version: app.version, url: `https://apps.apple.com/app/id${app.trackId}` };
}

/** An app that the store misses stays for a day. */
export const settle = (found: Sold | null, before: Sold | null | undefined, now: number) => {
  if (found || !before) return found;
  const missing = before.missing ?? new Date(now).toISOString();
  return now - Date.parse(missing) < PATIENCE ? { ...before, missing } : null;
};

/** The newest version that is not for sale yet. */
export const nextOf = (store: Sold | null, version: string | undefined, known: Next[]) => {
  const isNewer = (other: string) => !store || compare(other, store.version) > 0;
  const [next] = known
    .filter((step) => isNewer(step.version))
    .toSorted((a, b) => compare(b.version, a.version));
  return next ?? (version && isNewer(version) ? { version, state: 'coming' } : null);
};

/** Looks again for every app in the list. Undefined when the store answered for none of them. */
export async function refresh(before: Status, look: Look = lookUp, now = Date.now()) {
  const apps = { ...before.apps };
  let answers = 0;
  for (const [id, app] of Object.entries(before.apps)) {
    const { ios } = app;
    if (!ios?.bundle) continue;
    try {
      const store = settle(await look(ios.bundle), ios.store, now);
      // Only Apple's side of the review says how far a version is, and this does not ask there.
      const next = nextOf(store, ios.version, ios.next ? [ios.next] : []);
      apps[id] = { ...app, ios: { ...ios, store, next } };
      answers++;
    } catch {
      // It stays as it was.
    }
  }
  return answers ? { ...before, checkedAt: new Date(now).toISOString(), apps } : undefined;
}
