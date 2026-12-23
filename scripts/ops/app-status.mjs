// Finds out where each app can be used on phones, for the list on tupa.one/apps:
//
//   node scripts/ops/app-status.mjs [--out dist/app-status.json]
//
// The workflow "App status" runs it when an app changes, so nobody keeps the list by hand. Between those
// runs the Worker of dev.tupa.one looks into the store every hour. What is for sale comes from the public
// search of the App Store, Android apps from the releases on GitHub, and what is under way from the projects in `apps`. A key for
// App Store Connect adds whether Apple is reviewing it. It is optional, and only used to read:
// TUPA_ASC_KEY holds the text of the .p8 file, next to TUPA_ASC_KEY_ID and TUPA_ASC_ISSUER.
// The file goes public, so it says how far a version is and never why.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { compare, lookUp, nextOf, settle } from '../../apps/dev/src/worker/store.ts';
import { connect, stateOf, versionsOf } from './app-store.mjs';

const RELEASES = 'https://api.github.com/repos/Zhangdroid/tupa/releases?per_page=100';
const PUBLISHED = 'https://dev.tupa.one/data/apps.json';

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
      android: existsSync(join(folder, 'android')) && {
        version: /versionName = "([\d.]+)"/.exec(
          readFileSync(join(folder, 'android/app/build.gradle.kts'), 'utf8'),
        )?.[1],
      },
    };
  });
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

/** The newest Android version of each app on GitHub. Its tag says which: `trip-android-v1.2.0`. */
export async function lookOnGitHub(send = fetch) {
  const token = process.env.GITHUB_TOKEN;
  const answer = await send(RELEASES, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal: AbortSignal.timeout(20_000),
  });
  if (!answer.ok) throw Error(`GitHub answers ${answer.status}`);
  const found = {};
  for (const { tag_name, html_url, draft, prerelease } of await answer.json()) {
    const [, app, version] = /^([a-z\d-]+)-android-v(\d[\d.]*)$/.exec(tag_name) ?? [];
    if (!app || draft || (found[app] && compare(found[app].version, version) >= 0)) continue;
    found[app] = { version, url: html_url, ...(prerelease && { beta: true }) };
  }
  return found;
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
  const found = await attempt(bundle, () => look(bundle), problems);
  if (found === undefined && !before) return undefined;
  const store = found === undefined ? before.store : settle(found, before?.store, now);
  const steps = inside && (await attempt(bundle, () => inside(bundle), problems));
  const known =
    inside && steps === undefined
      ? // Apple's side did not answer.
        [before?.next].filter((next) => next && next.state !== 'coming')
      : (steps ?? []);
  // The ID and the version let the Worker look again without this repository.
  return { bundle, version, store, next: nextOf(store, version, known) };
}

const androidOf = (version, store = null) => ({
  store,
  // Before the first version is out, only that someone is at work on it.
  next: store ? nextOf(store, version, []) : { state: 'coming' },
});

/** `before` is the file that was published last. */
export async function readStatus(
  apps,
  before,
  { look = lookUp, onGitHub = lookOnGitHub, inside, now = Date.now() } = {},
) {
  const problems = [];
  const releases = apps.some(({ android }) => android)
    ? await attempt('Android', onGitHub, problems)
    : {};
  const all = {};
  for (const { id, ios, android } of apps)
    all[id] = {
      ios: ios
        ? await statusOf(ios, before?.apps?.[id]?.ios, { look, inside, now, problems })
        : null,
      android: android
        ? androidOf(android.version, releases ? releases[id] : before?.apps?.[id]?.android?.store)
        : null,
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
