// Finds out where each app can be used on phones, for the list on tupa.one/apps:
//
//   node scripts/ops/app-status.mjs [--out dist/app-status.json]
//
// The workflow "App status" runs it every hour, so nobody keeps the list by hand. What is for sale comes
// from the public search of the App Store, and what is under way from the projects in `apps`. A key for
// App Store Connect adds whether Apple is reviewing it. It is optional, and only used to read:
// TUPA_ASC_KEY holds the text of the .p8 file, next to TUPA_ASC_KEY_ID and TUPA_ASC_ISSUER.
// The file goes public, so it says how far a version is and never why.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { connect, stateOf, versionsOf } from './app-store.mjs';

const PUBLISHED = 'https://dev.tupa.one/data/apps.json';
/** The search of the store sometimes misses an app for a while. After this long it is really gone. */
const PATIENCE = 24 * 60 * 60 * 1000;

/** What Apple calls a version, in the four steps that everyone may know. */
const STEPS = {
  WAITING_FOR_REVIEW: 'waiting',
  IN_REVIEW: 'review',
  ACCEPTED: 'approved',
  PENDING_APPLE_RELEASE: 'approved',
  PENDING_DEVELOPER_RELEASE: 'approved',
  PROCESSING_FOR_DISTRIBUTION: 'approved',
  PROCESSING_FOR_APP_STORE: 'approved',
};

/** Above zero when `a` is the newer version. */
export const compare = (a, b) => {
  const [x, y] = [a, b].map((version) => version.split('.').map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++)
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};

/** Every app in the repository, with the ID and version of its iPhone app. */
export function findApps(root = 'apps') {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const folder = join(root, entry.name);
    const about = join(folder, 'package.json');
    if (!entry.isDirectory() || !existsSync(about)) return [];
    if (JSON.parse(readFileSync(about, 'utf8')).tupa === false) return [];
    const phone = join(folder, 'ios');
    const project =
      existsSync(phone) && readdirSync(phone).find((name) => name.endsWith('.xcodeproj'));
    const settings = project && readFileSync(join(phone, project, 'project.pbxproj'), 'utf8');
    const value = (name) => new RegExp(`${name} = "?([\\w.-]+)"?;`).exec(settings)?.[1];
    return {
      id: entry.name,
      ios: settings && {
        bundle: value('PRODUCT_BUNDLE_IDENTIFIER'),
        version: value('MARKETING_VERSION'),
      },
      android: existsSync(join(folder, 'android')),
    };
  });
}

/** The version for sale, or null. Throws when the store gives no answer. */
export async function lookUp(bundle, send = fetch) {
  const answer = await send(
    `https://itunes.apple.com/lookup?bundleId=${encodeURIComponent(bundle)}&country=us`,
    { signal: AbortSignal.timeout(20_000) },
  );
  if (!answer.ok) throw Error(`The App Store answers ${answer.status}`);
  const { results } = await answer.json();
  if (!Array.isArray(results)) throw Error('The App Store answers in another form');
  const app = results.find(({ bundleId }) => bundleId === bundle);
  if (!app) return null;
  if (!/^[\d.]+$/.test(app.version) || !Number.isInteger(app.trackId))
    throw Error('The App Store answers in another form');
  // Without a country, so that everyone gets their own store.
  return { version: app.version, url: `https://apps.apple.com/app/id${app.trackId}` };
}

/** Versions on their way through App Store Connect. Null when the app has no page there yet. */
export async function lookInside(api, bundle) {
  const [app] = await api('GET', `/v1/apps?filter[bundleId]=${encodeURIComponent(bundle)}`);
  if (!app) return null;
  return (await versionsOf(api, app)).flatMap((version) => {
    const state = STEPS[stateOf(version)];
    return state ? [{ version: version.attributes.versionString, state }] : [];
  });
}

const attempt = async (name, read, problems) => {
  try {
    return await read();
  } catch (error) {
    problems.push(`${name}: ${error.message}`);
    return undefined;
  }
};

/** One iPhone app. What could not be read stays as it was `before`. */
async function statusOf({ bundle, version }, before, { look, inside, now, problems }) {
  let store = await attempt(bundle, () => look(bundle), problems);
  if (store === undefined) {
    if (!before) return undefined;
    store = before.store;
  } else if (store === null && before?.store) {
    const missing = before.store.missing ?? new Date(now).toISOString();
    if (now - Date.parse(missing) < PATIENCE) store = { ...before.store, missing };
  }
  const isNewer = (other) => !store || compare(other, store.version) > 0;
  const steps = inside && (await attempt(bundle, () => inside(bundle), problems));
  const known =
    inside && steps === undefined
      ? // Apple's side did not answer.
        [before?.next].filter((next) => next && next.state !== 'coming')
      : (steps ?? []);
  const next = known
    .filter((step) => isNewer(step.version))
    .toSorted((a, b) => compare(b.version, a.version))[0];
  return {
    store,
    next: next ?? (version && isNewer(version) ? { version, state: 'coming' } : null),
  };
}

/** `before` is the file that was published last. */
export async function readStatus(apps, before, { look = lookUp, inside, now = Date.now() } = {}) {
  const problems = [];
  const all = {};
  for (const { id, ios, android } of apps)
    all[id] = {
      ios: ios
        ? await statusOf(ios, before?.apps?.[id]?.ios, { look, inside, now, problems })
        : null,
      android: android ? { store: null, next: { state: 'coming' } } : null,
    };
  return { status: { checkedAt: new Date(now).toISOString(), apps: all }, problems };
}

async function readPublished() {
  const answer = await fetch(PUBLISHED, { signal: AbortSignal.timeout(20_000) });
  if (answer.status === 404) return undefined;
  // Without it a gap in the store would look like news, so better no result than a wrong one.
  if (!answer.ok) throw Error(`${PUBLISHED} answers ${answer.status}`);
  return answer.json();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { values } = parseArgs({
    options: { out: { type: 'string', default: 'dist/app-status.json' } },
  });
  const { TUPA_ASC_KEY: key, TUPA_ASC_KEY_ID: keyId, TUPA_ASC_ISSUER: issuer } = process.env;
  const api = key && keyId && issuer && connect({ key, keyId, issuer });
  const { status, problems } = await readStatus(findApps(), await readPublished(), {
    inside: api ? (bundle) => lookInside(api, bundle) : undefined,
  });
  mkdirSync(dirname(values.out), { recursive: true });
  writeFileSync(values.out, JSON.stringify(status));
  console.log(JSON.stringify(status, null, 2));
  for (const problem of problems) console.log(`::warning::${problem}`);
}
