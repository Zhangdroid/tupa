import type { AccountUser } from './index';

/**
 * Whether this is the public demo, which `build-web.mjs --demo` builds. It has no server: a visitor
 * is signed in from the start, and what they change stays in their own browser.
 */
export const isDemo = Boolean(import.meta.env.VITE_TUPA_DEMO);

/** Differs for each build, so that a new release brings its own examples. */
export const demoBuild = String(import.meta.env.VITE_TUPA_DEMO ?? '');

/** The person every visitor is. */
export const demoUser: AccountUser = {
  id: 'demo',
  email: 'alex@example.com',
  name: 'Alex',
  zoneId: 'demo',
};

/** Where the demo keeps what a visitor changed. Each app adds its path. */
export const demoStorage = 'tupa.demo.';

/** Brings back the examples of every app. Reload the page afterwards. */
export function forgetDemo(storage: Storage = localStorage) {
  for (const key of Object.keys(storage)) if (key.startsWith(demoStorage)) storage.removeItem(key);
}
