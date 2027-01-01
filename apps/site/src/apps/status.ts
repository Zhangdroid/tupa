/**
 * How far an app is on phones. The Worker of dev.tupa.one finds it out every hour, and the one of
 * this site writes it into the page. Whatever is missing or in another form counts as unknown.
 */
export interface Phone {
  /** What everyone can get. */
  store: { version: string; url: string; beta?: true } | null;
  /** What comes next. */
  next: { version?: string; state: Step } | null;
}
export const STEPS = ['coming', 'waiting', 'review', 'approved'] as const;
export type Step = (typeof STEPS)[number];
export type Platform = 'ios' | 'android';
export interface Status {
  checkedAt: number;
  /** Null when there is no such app yet, and undefined when nobody knows. */
  of: (app: string, platform: Platform) => Phone | null | undefined;
}

type Loose = Record<string, unknown>;
const isObject = (value: unknown): value is Loose => typeof value === 'object' && value !== null;
const isVersion = (value: unknown): value is string =>
  typeof value === 'string' && /^\d[\d.]{0,15}$/.test(value);

const phoneOf = (value: unknown): Phone | null | undefined => {
  if (value === null) return null;
  if (!isObject(value)) return undefined;
  const { store, next } = value;
  const isSold =
    isObject(store) &&
    isVersion(store['version']) &&
    typeof store['url'] === 'string' &&
    /^https:\/\/((apps\.apple|play\.google)\.com|github\.com\/Zhangdroid\/tupa\/releases)\//.test(
      store['url'],
    );
  const step = isObject(next) ? STEPS.find((name) => name === next['state']) : undefined;
  const version = isObject(next) && isVersion(next['version']) ? next['version'] : undefined;
  // Neither for sale nor on its way is no answer.
  if (!isSold && !step) return undefined;
  return {
    store: isSold
      ? {
          version: store['version'] as string,
          url: store['url'] as string,
          ...(store['beta'] === true && { beta: true }),
        }
      : null,
    next: step ? { state: step, ...(version && { version }) } : null,
  };
};

export const readStatus = (text: string | null | undefined): Status | undefined => {
  let value: unknown;
  try {
    value = JSON.parse(text ?? '');
  } catch {
    return undefined;
  }
  if (!isObject(value) || !isObject(value['apps'])) return undefined;
  const { apps } = value as { apps: Loose };
  const checkedAt = Date.parse(String(value['checkedAt']));
  if (Number.isNaN(checkedAt)) return undefined;
  return {
    checkedAt,
    of: (app, platform) => {
      const found = Object.hasOwn(apps, app) ? apps[app] : undefined;
      return isObject(found) ? phoneOf(found[platform]) : undefined;
    },
  };
};

/** Only IDs in the current deployment are links. Never accept a URL from this document. */
export function readDemo(text: string | null | undefined): ReadonlySet<string> | undefined {
  let data: unknown;
  try {
    data = JSON.parse(text ?? '');
  } catch {
    return undefined;
  }
  if (!isObject(data) || typeof data['version'] !== 'string' || !data['version'].trim())
    return undefined;
  const ids = data['apps'];
  if (
    !Array.isArray(ids) ||
    !ids.includes('home') ||
    !ids.every((id) => typeof id === 'string' && /^[a-z][a-z0-9-]*$/.test(id))
  )
    return undefined;
  return new Set<string>(ids);
}
