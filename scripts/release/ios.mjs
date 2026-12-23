// Releases an iPhone app from a tag, on a computer of GitHub. See docs/operate/release-iphone.md.
//
//   node scripts/release/ios.mjs plan trip-ios-v2.0.1     # what the tag asks for, and whether main passed
//   node scripts/release/ios.mjs build trip-ios-v2.0.1    # on a Mac: sign and upload
//   node scripts/release/ios.mjs submit trip-ios-v2.0.1 23
//
// A tag that ends in `-test` goes as far as Apple's check of the signed app. It uploads nothing.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import {
  EDITABLE,
  connect,
  fill,
  findApp,
  parseTexts,
  stateOf,
  submit,
  versionsOf,
} from '../ops/app-store.mjs';

const TEAM = 'RD548YMR7R';
/** Versions that are in the store now, or were. Any other one is on its way. */
const OUT = [
  'READY_FOR_DISTRIBUTION',
  'READY_FOR_SALE',
  'REPLACED_WITH_NEW_VERSION',
  'REMOVED_FROM_SALE',
  'DEVELOPER_REMOVED_FROM_SALE',
];
const LIVE = OUT.slice(0, 2);

/** `trip-ios-v2.0.1` is version 2.0.1 of `apps/trip`. */
export function readTag(tag) {
  const [, app, version, test] =
    /^([a-z][a-z0-9-]*)-ios-v(\d+(?:\.\d+){1,2})(-test)?$/.exec(tag ?? '') ?? [];
  if (!app) throw Error(`"${tag}" is not a tag like trip-ios-v2.0.1`);
  return { app, version, test: Boolean(test) };
}

/** What the files of an app say about it. The Xcode project is the only place for its ID. */
export function readApp(app) {
  const folder = `apps/${app}/ios`;
  const name =
    existsSync(folder) && readdirSync(folder).find((file) => file.endsWith('.xcodeproj'));
  if (!name) throw Error(`apps/${app} has no iPhone app`);
  const project = join(folder, name, 'project.pbxproj');
  const source = readFileSync(project, 'utf8');
  const store = `apps/${app}/store`;
  const choice = join(store, 'release.json');
  const { afterApproval = 'manual' } = existsSync(choice)
    ? JSON.parse(readFileSync(choice, 'utf8'))
    : {};
  if (!['manual', 'automatic'].includes(afterApproval))
    throw Error(`${choice}: "afterApproval" is manual or automatic`);
  return {
    project,
    store,
    scheme: name.slice(0, -'.xcodeproj'.length),
    bundle: /PRODUCT_BUNDLE_IDENTIFIER = "?([\w.-]+)"?;/.exec(source)[1],
    build: Number(/CURRENT_PROJECT_VERSION = (\d+);/.exec(source)[1]),
    releaseType: afterApproval === 'automatic' ? 'AFTER_APPROVAL' : 'MANUAL',
  };
}

/**
 * Signs only the app. The same settings on the command line would also reach its packages, which
 * take no profile.
 */
export function signedProject(source, { version, build, profile }) {
  const signed = source
    .replaceAll(
      'CODE_SIGN_STYLE = Automatic;',
      `CODE_SIGN_STYLE = Manual; DEVELOPMENT_TEAM = ${TEAM}; CODE_SIGN_IDENTITY = "Apple Distribution"; PROVISIONING_PROFILE_SPECIFIER = "${profile}";`,
    )
    .replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${version};`)
    .replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${build};`);
  if (!signed.includes(profile)) throw Error('The project does not sign automatically');
  return signed;
}

/** The first number that no build of the app has used. */
export const nextBuild = (project, builds) =>
  Math.max(project, ...builds.map((build) => Number.parseInt(build.attributes.version, 10) || 0)) +
  1;

/** Why Apple would refuse this version, in words. Nothing when it can go ahead. */
export function obstacle(all, name) {
  const mine = all.find((version) => version.attributes.versionString === name);
  if (mine) return EDITABLE.includes(stateOf(mine)) ? '' : `Version ${name} is ${stateOf(mine)}.`;
  const other = all.find((version) => !OUT.includes(stateOf(version)));
  return other
    ? `Version ${other.attributes.versionString} is ${stateOf(other)}. Apple takes one new version at a time: release it, or take it back, in App Store Connect.`
    : '';
}

const readTexts = (store) => {
  const folder = join(store, 'texts');
  if (!existsSync(folder)) throw Error(`${folder} is missing. See docs/build/app-store.md.`);
  return Object.fromEntries(
    readdirSync(folder)
      .filter((file) => file.endsWith('.md'))
      .map((file) => [file.slice(0, -3), parseTexts(readFileSync(join(folder, file), 'utf8'))]),
  );
};

/** Nobody should read the news of the last version again. */
export async function staleNews(api, all, texts) {
  const live = all.find((version) => LIVE.includes(stateOf(version)));
  if (!live) return [];
  const pages = await api(
    'GET',
    `/v1/appStoreVersions/${live.id}/appStoreVersionLocalizations?limit=50`,
  );
  return pages
    .filter(
      ({ attributes: { locale, whatsNew } }) =>
        !texts[locale]?.whatsNew || texts[locale].whatsNew === whatsNew?.trim(),
    )
    .map(({ attributes }) => attributes.locale);
}

const output = (values) => {
  const lines = Object.entries(values).map(([name, value]) => `${name}=${value}\n`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines.join(''));
  console.log(lines.join('').trimEnd());
};

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const contains = (branch) => {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', 'HEAD', `origin/${branch}`]);
    return true;
  } catch {
    return false;
  }
};

/** `live` holds only commits of main that passed every check, so it says whether this one did. */
async function passed() {
  const fetchBranches = () => git('fetch', '--quiet', 'origin', 'main', 'live');
  fetchBranches();
  if (!contains('main')) throw Error('Put the tag on a commit of main.');
  const commit = git('rev-parse', 'HEAD');
  for (let minute = 0; minute < 75; minute++) {
    if (contains('live')) return;
    if (!minute) console.log('Waiting until the checks of this commit pass.');
    const response = await fetch(
      `https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/report.yml/runs?head_sha=${commit}`,
      { headers: { authorization: `Bearer ${process.env.GH_TOKEN}` } },
    );
    const runs = response.ok ? (await response.json()).workflow_runs : [];
    // A film that failed ends the run as a failure too, but `live` has moved by then.
    if (runs[0]?.conclusion === 'failure') {
      fetchBranches();
      if (contains('live')) return;
      throw Error(`The checks of this commit failed: ${runs[0].html_url}`);
    }
    await sleep(60_000);
    fetchBranches();
  }
  throw Error('The checks of this commit did not end. Run this job again when they pass.');
}

async function plan(tag) {
  const { app, version, test } = readTag(tag);
  const found = readApp(app);
  if (!test) {
    readTexts(found.store);
    await passed();
  }
  output({ test });
  console.log(
    `${found.bundle} ${version}: ${test ? 'a test, nothing is uploaded' : found.releaseType === 'MANUAL' ? 'a person releases it after the approval' : 'it releases itself after the approval'}`,
  );
}

const credentials = () => {
  const { ASC_KEY: key, ASC_KEY_ID: keyId, ASC_ISSUER: issuer } = process.env;
  if (!key || !keyId || !issuer) throw Error('ASC_KEY, ASC_KEY_ID and ASC_ISSUER are missing');
  return { key, keyId, issuer };
};

/** Commands of Xcode run code of the project, so they never see a secret. */
const safeEnv = () =>
  Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !/^(ASC|IOS_CERTIFICATE)/.test(name)),
  );
const run = (command, args, options) =>
  execFileSync(command, args, { stdio: 'inherit', env: safeEnv(), ...options });
const read = (command, args, options) =>
  run(command, args, { stdio: ['pipe', 'pipe', 'inherit'], encoding: 'utf8', ...options }).trim();

/** A new keychain with the certificate, only for this run. Returns the certificate's serial number. */
function openKeychain(work) {
  const { IOS_CERTIFICATE, IOS_CERTIFICATE_PASSWORD } = process.env;
  if (!IOS_CERTIFICATE || !IOS_CERTIFICATE_PASSWORD)
    throw Error('IOS_CERTIFICATE and IOS_CERTIFICATE_PASSWORD are missing');
  const path = join(work, 'release.keychain-db');
  const file = join(work, 'certificate.p12');
  const password = randomBytes(24).toString('hex');
  writeFileSync(file, Buffer.from(IOS_CERTIFICATE, 'base64'), { mode: 0o600 });
  // An error of execFileSync shows its arguments, and these hold passwords.
  const security = (...args) => {
    try {
      execFileSync('security', args, { stdio: 'ignore', env: safeEnv() });
    } catch {
      throw Error(`security ${args[0]} failed`);
    }
  };
  security('create-keychain', '-p', password, path);
  security('set-keychain-settings', '-lut', '7200', path);
  security('unlock-keychain', '-p', password, path);
  security(
    ...['import', file, '-k', path, '-P', IOS_CERTIFICATE_PASSWORD, '-f', 'pkcs12'],
    ...['-T', '/usr/bin/codesign'],
  );
  security('set-key-partition-list', '-S', 'apple-tool:,apple:', '-s', '-k', password, path);
  const before = read('security', ['list-keychains', '-d', 'user'])
    .split('\n')
    .map((line) => line.trim().replaceAll('"', ''))
    .filter(Boolean);
  security('list-keychains', '-d', 'user', '-s', path, ...before);
  rmSync(file);
  const certificate = read('security', [
    'find-certificate',
    '-c',
    'Apple Distribution',
    '-p',
    path,
  ]);
  const serial = read('openssl', ['x509', '-noout', '-serial'], { input: certificate });
  return {
    serial: serial.replace('serial=', ''),
    close: () => {
      security('list-keychains', '-d', 'user', '-s', ...before);
      security('delete-keychain', path);
    },
  };
}

const sameSerial = (one, other) =>
  one.replace(/^0+/, '').toUpperCase() === other.replace(/^0+/, '').toUpperCase();

/** Makes the profile anew for each release, so it never runs out and knows the newest abilities. */
export async function makeProfile(api, bundle, serial) {
  const certificate = (await api('GET', '/v1/certificates?limit=200')).find(({ attributes }) =>
    sameSerial(attributes.serialNumber, serial),
  );
  if (!certificate)
    throw Error(
      'Apple does not know the certificate. Renew it: node scripts/release/ios-connect.mjs',
    );
  const id = (
    await api('GET', `/v1/bundleIds?filter[identifier]=${encodeURIComponent(bundle)}&limit=200`)
  ).find(({ attributes }) => attributes.identifier === bundle);
  if (!id) throw Error(`${bundle} is not registered at Apple`);
  const name = `Tupa GitHub ${bundle}`;
  const old = await api('GET', `/v1/profiles?filter[name]=${encodeURIComponent(name)}&limit=200`);
  for (const profile of old)
    if (profile.attributes.name === name) await api('DELETE', `/v1/profiles/${profile.id}`);
  const { attributes } = await api('POST', '/v1/profiles', {
    type: 'profiles',
    attributes: { name, profileType: 'IOS_APP_STORE' },
    relationships: {
      bundleId: { data: { type: 'bundleIds', id: id.id } },
      certificates: { data: [{ type: 'certificates', id: certificate.id }] },
    },
  });
  return attributes;
}

async function build(tag) {
  const { app: folder, version, test } = readTag(tag);
  const found = readApp(folder);
  const secret = credentials();
  const api = connect(secret);
  const app = await findApp(api, found.bundle).catch((error) => {
    // The first version of an app is made on Apple's website. A test can come before it.
    if (test) return console.log(`${error.message}. Apple's check is left out.`);
    throw error;
  });
  if (app) {
    const all = await versionsOf(api, app);
    const problem = obstacle(all, version);
    if (problem && !test) throw Error(problem);
    if (problem) console.log(`A real release would stop here: ${problem}`);
    const stale = test ? [] : await staleNews(api, all, readTexts(found.store));
    if (stale.length)
      throw Error(
        `"What's new" is missing or still about the last version in ${stale.join(', ')}. Change apps/${folder}/store/texts.`,
      );
  }
  const builds = app
    ? await api('GET', `/v1/builds?filter[app]=${app.id}&sort=-uploadedDate&limit=200`)
    : [];
  const number = nextBuild(found.build, builds);
  console.log(`${found.bundle} ${version}, build ${number}`);

  const work = mkdtempSync(join(process.env.RUNNER_TEMP ?? tmpdir(), 'ios-'));
  const original = readFileSync(found.project, 'utf8');
  const keychain = openKeychain(work);
  try {
    const profile = await makeProfile(api, found.bundle, keychain.serial);
    const profiles = join(homedir(), 'Library/Developer/Xcode/UserData/Provisioning Profiles');
    mkdirSync(profiles, { recursive: true });
    writeFileSync(
      join(profiles, `${profile.uuid}.mobileprovision`),
      Buffer.from(profile.profileContent, 'base64'),
    );
    writeFileSync(
      found.project,
      signedProject(original, { version, build: number, profile: profile.name }),
    );
    const archive = join(work, 'app.xcarchive');
    run('xcodebuild', [
      ...['archive', '-project', join(found.project, '..'), '-scheme', found.scheme],
      ...['-configuration', 'Release', '-destination', 'generic/platform=iOS'],
      ...['-archivePath', archive, '-derivedDataPath', join(work, 'derived'), '-quiet'],
    ]);
    // The names of the functions, for scripts/ops/read-crash.mjs. The workflow keeps them.
    if (process.env.RUNNER_TEMP)
      cpSync(join(archive, 'dSYMs'), join(process.env.RUNNER_TEMP, 'symbols'), { recursive: true });
    const options = join(work, 'export.plist');
    writeFileSync(
      options,
      JSON.stringify({
        method: 'app-store-connect',
        destination: 'export',
        teamID: TEAM,
        signingStyle: 'manual',
        signingCertificate: 'Apple Distribution',
        provisioningProfiles: { [found.bundle]: profile.name },
        manageAppVersionAndBuildNumber: false,
      }),
    );
    run('plutil', ['-convert', 'xml1', options]);
    run('xcodebuild', [
      ...['-exportArchive', '-archivePath', archive, '-exportPath', join(work, 'out')],
      ...['-exportOptionsPlist', options],
    ]);
    const file = readdirSync(join(work, 'out')).find((name) => name.endsWith('.ipa'));
    if (!file) throw Error('Xcode made no app');
    const ipa = join(work, 'out', file);
    checkSigned(ipa, work, { ...found, version, number });
    if (app) {
      const keys = join(work, 'keys');
      mkdirSync(keys, { mode: 0o700 });
      writeFileSync(join(keys, `AuthKey_${secret.keyId}.p8`), secret.key, { mode: 0o600 });
      for (const action of ['--validate-app', ...(test ? [] : ['--upload-app'])])
        run(
          'xcrun',
          [
            ...['altool', action, '-f', ipa, '-t', 'ios'],
            ...['--apiKey', secret.keyId, '--apiIssuer', secret.issuer],
          ],
          { env: { ...safeEnv(), API_PRIVATE_KEYS_DIR: keys } },
        );
    }
    output({ build: number });
  } finally {
    writeFileSync(found.project, original);
    keychain.close();
    rmSync(work, { recursive: true, force: true });
  }
}

/** Looks into the finished app: the signature holds, and it says what the tag asked for. */
function checkSigned(ipa, work, { bundle, version, number }) {
  const folder = join(work, 'look');
  run('ditto', ['-x', '-k', ipa, folder]);
  const payload = join(folder, 'Payload');
  const app = join(payload, readdirSync(payload)[0]);
  run('codesign', ['--verify', '--deep', '--strict', app]);
  const info = JSON.parse(
    read('plutil', ['-convert', 'json', '-o', '-', join(app, 'Info.plist')], {
      maxBuffer: 2 ** 24,
    }),
  );
  const says = [info.CFBundleIdentifier, info.CFBundleShortVersionString, info.CFBundleVersion];
  const asked = [bundle, version, String(number)];
  if (says.join() !== asked.join())
    throw Error(`The app says ${says.join(' ')}, not ${asked.join(' ')}`);
  const rights = JSON.parse(
    read('plutil', ['-convert', 'json', '-o', '-', '-'], {
      input: execFileSync('codesign', ['-d', '--entitlements', '-', '--xml', app], {
        stdio: ['ignore', 'pipe', 'ignore'],
      }),
    }),
  );
  if (rights['get-task-allow'] || !rights['keychain-access-groups']?.length)
    throw Error('The app has the wrong rights');
  console.log(`Signed: ${says.join(' ')}, with ${Object.keys(rights).sort().join(', ')}`);
}

/** Apple looks at an upload for some minutes before it can go to a review. */
export async function processed(api, app, version, number, wait = () => sleep(30_000)) {
  for (let turn = 0; turn < 120; turn++) {
    const [found] = await api(
      'GET',
      `/v1/builds?filter[app]=${app.id}&filter[version]=${number}&filter[preReleaseVersion.version]=${version}`,
    );
    const state = found?.attributes.processingState;
    if (state === 'VALID') return;
    if (state && state !== 'PROCESSING') throw Error(`Apple says build ${number} is ${state}`);
    await wait();
  }
  throw Error(`Apple is still busy with build ${number}. Run this job again later.`);
}

/** The account that App Review used for the last version. Apple keeps it, so no copy is needed. */
export async function lastReviewer(api, all) {
  for (const version of all) {
    const detail = await api(
      'GET',
      `/v1/appStoreVersions/${version.id}/appStoreReviewDetail`,
    ).catch(() => null);
    const { demoAccountName: email, demoAccountPassword: password } = detail?.attributes ?? {};
    if (email && password) return { email, password };
  }
  throw Error('No earlier version names an account for the reviewer. Submit this one by hand.');
}

async function send(tag, number) {
  const { app: folder, version, test } = readTag(tag);
  if (test) throw Error('A test is never submitted');
  if (!/^\d+$/.test(number ?? '')) throw Error('Name the number of the build');
  const found = readApp(folder);
  const api = connect(credentials());
  const app = await findApp(api, found.bundle);
  const all = await versionsOf(api, app);
  const problem = obstacle(all, version);
  if (problem) throw Error(problem);
  const account = await lastReviewer(api, all);
  if (process.env.GITHUB_ACTIONS) console.log(`::add-mask::${account.password}`);
  await processed(api, app, version, number);
  const { renewTrips } = await import('./trips.mjs');
  // The main app shows every kind of record, so its reviewer has photos, files and notes too.
  const files = folder === 'home' ? resolve('apps/demo/public/demo') : undefined;
  const people = { reviewer: { name: 'Alex', ...account } };
  await renewTrips('https://review.tupa.one', people, undefined, files);
  const { store, releaseType } = found;
  await fill(api, app, { store, version, account, releaseType });
  await submit(api, app, { version, build: number, releaseType });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [command, ...args] = process.argv.slice(2);
  const commands = { plan, build, submit: send };
  if (!commands[command])
    throw Error('Use plan, build or submit as shown at the top of this file.');
  try {
    await commands[command](...args);
  } catch (error) {
    console.error(process.env.GITHUB_ACTIONS ? `::error::${error.message}` : error.message);
    process.exitCode = 1;
  }
}
