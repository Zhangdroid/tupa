// Fills in the App Store page of an app from the files in its `store` folder, and submits it:
//
//   node scripts/ops/app-store.mjs status one.tupa.trip
//   node scripts/ops/app-store.mjs fill one.tupa.trip --store apps/trip/store --version 2.0 \
//     --pictures <folder> --reviewer <file> [--contact-from <bundle ID>]
//   node scripts/ops/app-store.mjs submit one.tupa.trip --version 2.0 --build 20
//
// `status` only reads. The key comes from three variables: TUPA_ASC_KEY (path of the .p8 file),
// TUPA_ASC_KEY_ID and TUPA_ASC_ISSUER. The reviewer file is JSON with `email` and `password`,
// or the one that scripts/review.mjs keeps.
// An approved version waits until a person releases it. The first version of an app has no contact for
// App Review yet: --contact-from takes the one of another app of the same team.
import { createHash, sign } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const API = 'https://api.appstoreconnect.apple.com';
/**
 * The largest iPhone. The store scales it down for the others. Apple prefers its newer asset library
 * for pictures, and still takes these sets.
 */
const DISPLAY = 'APP_IPHONE_67';
const SITE = 'https://tupa.one/';
const SUPPORT = SITE + 'support';
const LIMITS = {
  subtitle: 30,
  promotionalText: 170,
  keywords: 100,
  whatsNew: 4000,
  description: 4000,
};
const HEADINGS = {
  Subtitle: 'subtitle',
  'Promotional text': 'promotionalText',
  Keywords: 'keywords',
  "What's new": 'whatsNew',
  Description: 'description',
};
export const EDITABLE = [
  'PREPARE_FOR_SUBMISSION',
  'DEVELOPER_REJECTED',
  'REJECTED',
  'METADATA_REJECTED',
  'INVALID_BINARY',
];

/** Reads one language of the store page. Throws when a part is missing or too long for the store. */
export function parseTexts(markdown) {
  const texts = {};
  for (const part of markdown.split(/^## /m).slice(1)) {
    const end = part.indexOf('\n');
    const key = HEADINGS[part.slice(0, end).trim()];
    if (!key) throw Error(`Unknown heading: ${part.slice(0, end)}`);
    texts[key] = part.slice(end).trim();
  }
  for (const [key, limit] of Object.entries(LIMITS)) {
    // The first version of an app has nothing new.
    if (!texts[key] && key === 'whatsNew') continue;
    if (!texts[key]) throw Error(`${key} is missing`);
    const length = [...texts[key]].length;
    if (length > limit) throw Error(`${key} has ${length} characters, the store takes ${limit}`);
  }
  return texts;
}

/** The folder of pictures for a language of the store: `en-US` is `en`, `zh-Hans` stays. */
export const pictureLanguage = (locale) =>
  locale.startsWith('zh-') ? locale : locale.split('-')[0];

/** The account for App Review. The file of the review server also holds the one that runs it. */
export function readReviewer(json) {
  const found = JSON.parse(json);
  const { email, password } = found.reviewer ?? found;
  if (!email || !password) throw Error('The reviewer file needs "email" and "password"');
  return { email, password };
}

function token({ key, keyId, issuer }) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const text = `${encode({ alg: 'ES256', kid: keyId, typ: 'JWT' })}.${encode({
    iss: issuer,
    iat: now,
    exp: now + 600,
    aud: 'appstoreconnect-v1',
  })}`;
  const signature = sign('sha256', Buffer.from(text), { key, dsaEncoding: 'ieee-p1363' });
  return `${text}.${signature.toString('base64url')}`;
}

export function connect(credentials, send = fetch) {
  return async (method, path, data) => {
    const response = await send(path.startsWith('https:') ? path : API + path, {
      method,
      headers: {
        authorization: `Bearer ${token(credentials)}`,
        ...(data && { 'content-type': 'application/json' }),
      },
      body: data && JSON.stringify({ data }),
    });
    const body = response.status === 204 ? {} : await response.json();
    if (!response.ok)
      throw Error(
        `${method} ${path.split('?')[0]}: ${response.status} ${(body.errors ?? [])
          .map((error) => error.detail ?? error.title)
          .join(' ')}`,
      );
    return body.data;
  };
}

const to = (type, id) => ({ data: { type, id } });

export async function findApp(api, bundle) {
  const [app] = await api('GET', `/v1/apps?filter[bundleId]=${encodeURIComponent(bundle)}`);
  if (!app) throw Error(`No app has the ID ${bundle}`);
  return app;
}

export const versionsOf = (api, app) =>
  api('GET', `/v1/apps/${app.id}/appStoreVersions?filter[platform]=IOS&limit=20`);

/** Reads both the new name of this field and the one before. */
export const stateOf = (item) => item.attributes.appVersionState ?? item.attributes.appStoreState;

async function status(api, app) {
  console.log(`${app.attributes.name} (${app.id})`);
  for (const version of await versionsOf(api, app))
    console.log(
      `version ${version.attributes.versionString}: ${stateOf(version)}, release ${version.attributes.releaseType}`,
    );
  for (const build of await api(
    'GET',
    `/v1/builds?filter[app]=${app.id}&sort=-uploadedDate&limit=5`,
  ))
    console.log(`build ${build.attributes.version}: ${build.attributes.processingState}`);
}

/** Finds the version, or makes it. Never touches one that is live or with Apple. */
export async function openVersion(api, app, name, releaseType = 'MANUAL') {
  const all = await versionsOf(api, app);
  const found = all.find((version) => version.attributes.versionString === name);
  if (found && !EDITABLE.includes(stateOf(found)))
    throw Error(`Version ${name} is ${stateOf(found)}, so it can't be changed`);
  const attributes = { versionString: name, releaseType };
  if (found)
    return api('PATCH', `/v1/appStoreVersions/${found.id}`, {
      type: 'appStoreVersions',
      id: found.id,
      attributes,
    });
  return api('POST', '/v1/appStoreVersions', {
    type: 'appStoreVersions',
    attributes: { ...attributes, platform: 'IOS' },
    relationships: { app: to('apps', app.id) },
  });
}

/** Changes the entry of a language, or adds it with what only a new one needs. */
async function write(api, type, entries, locale, attributes, parent, fresh = {}) {
  const found = entries.find((entry) => entry.attributes.locale === locale);
  return found
    ? api('PATCH', `/v1/${type}/${found.id}`, { type, id: found.id, attributes })
    : api('POST', `/v1/${type}`, {
        type,
        attributes: { ...fresh, ...attributes, locale },
        relationships: parent,
      });
}

async function replacePictures(api, localization, folder, send = fetch) {
  const files = readdirSync(folder)
    .filter((name) => name.endsWith('.jpg'))
    .sort();
  if (!files.length || files.length > 10) throw Error(`${folder} needs 1 to 10 pictures`);
  const sets = await api(
    'GET',
    `/v1/appStoreVersionLocalizations/${localization.id}/appScreenshotSets?limit=50`,
  );
  // A new version starts with the pictures of the last one. They show the old app.
  for (const set of sets) await api('DELETE', `/v1/appScreenshotSets/${set.id}`);
  const set = await api('POST', '/v1/appScreenshotSets', {
    type: 'appScreenshotSets',
    attributes: { screenshotDisplayType: DISPLAY },
    relationships: {
      appStoreVersionLocalization: to('appStoreVersionLocalizations', localization.id),
    },
  });
  for (const fileName of files) {
    const bytes = readFileSync(join(folder, fileName));
    const picture = await api('POST', '/v1/appScreenshots', {
      type: 'appScreenshots',
      attributes: { fileName, fileSize: bytes.length },
      relationships: { appScreenshotSet: to('appScreenshotSets', set.id) },
    });
    for (const part of picture.attributes.uploadOperations) {
      const response = await send(part.url, {
        method: part.method,
        headers: Object.fromEntries(part.requestHeaders.map(({ name, value }) => [name, value])),
        body: bytes.subarray(part.offset, part.offset + part.length),
      });
      if (!response.ok) throw Error(`${fileName}: the upload answered ${response.status}`);
    }
    await api('PATCH', `/v1/appScreenshots/${picture.id}`, {
      type: 'appScreenshots',
      id: picture.id,
      attributes: {
        uploaded: true,
        sourceFileChecksum: createHash('md5').update(bytes).digest('hex'),
      },
    });
  }
  return files.length;
}

const reviewDetail = (api, version) =>
  api('GET', `/v1/appStoreVersions/${version.id}/appStoreReviewDetail`).catch(() => null);

/** The page of a language. The store refuses news in the first version, and wants them later. */
export function pageOf({ subtitle: _, whatsNew, ...page }, isFirst, locale) {
  if (!isFirst && !whatsNew) throw Error(`${locale}: whatsNew is missing`);
  return { ...page, supportUrl: SUPPORT, marketingUrl: SITE, ...(!isFirst && { whatsNew }) };
}

export async function fill(
  api,
  app,
  {
    store,
    version: name,
    pictures,
    reviewer,
    account: known,
    releaseType,
    'contact-from': contactFrom,
  },
) {
  // Everything is read and checked before the first change.
  const texts = Object.fromEntries(
    readdirSync(join(store, 'texts'))
      .filter((file) => file.endsWith('.md'))
      .map((file) => [
        file.slice(0, -3),
        parseTexts(readFileSync(join(store, 'texts', file), 'utf8')),
      ]),
  );
  const notes = readFileSync(join(store, 'review-notes.txt'), 'utf8').trim();
  if (notes.length > 4000) throw Error('The notes for the reviewer are longer than 4000');
  const account = known ?? (reviewer && readReviewer(readFileSync(reviewer, 'utf8')));
  if (pictures)
    for (const locale of Object.keys(texts))
      if (!existsSync(join(pictures, pictureLanguage(locale))))
        throw Error(`No pictures for ${locale}`);

  const before = await versionsOf(api, app);
  const isFirst = before.every((item) => item.attributes.versionString === name);
  const filled = Object.entries(texts).map(([locale, text]) => [
    locale,
    text.subtitle,
    pageOf(text, isFirst, locale),
  ]);
  const version = await openVersion(api, app, name, releaseType);
  console.log(
    `version ${name}: open, ${releaseType === 'AFTER_APPROVAL' ? 'it releases itself' : 'a person releases it'} after the approval`,
  );

  const infos = await api('GET', `/v1/apps/${app.id}/appInfos`);
  const info = infos.find((item) =>
    EDITABLE.includes(item.attributes.state ?? item.attributes.appStoreState),
  );
  if (!info) throw Error('The app has no page that can be changed');
  const names = await api('GET', `/v1/appInfos/${info.id}/appInfoLocalizations?limit=50`);
  for (const [locale, subtitle] of filled)
    await write(
      api,
      'appInfoLocalizations',
      names,
      locale,
      { subtitle, privacyPolicyUrl: SITE + 'privacy' },
      { appInfo: to('appInfos', info.id) },
      { name: app.attributes.name },
    );
  // A new language here gives the version a page in it, so the pages are read only now.
  const pages = await api(
    'GET',
    `/v1/appStoreVersions/${version.id}/appStoreVersionLocalizations?limit=50`,
  );
  for (const [locale, , page] of filled) {
    const localization = await write(api, 'appStoreVersionLocalizations', pages, locale, page, {
      appStoreVersion: to('appStoreVersions', version.id),
    });
    const count = pictures
      ? await replacePictures(api, localization, join(pictures, pictureLanguage(locale)))
      : 'unchanged';
    console.log(`${locale}: texts, pictures ${count}`);
  }

  const current = await reviewDetail(api, version);
  let last = before.find((item) => item.id !== version.id);
  if (!last && contactFrom) [last] = await versionsOf(api, await findApp(api, contactFrom));
  const contact = current?.attributes.contactEmail
    ? current
    : last && (await reviewDetail(api, last));
  const { contactFirstName, contactLastName, contactPhone, contactEmail } =
    contact?.attributes ?? {};
  const attributes = {
    notes,
    contactFirstName,
    contactLastName,
    contactPhone,
    contactEmail,
    ...(account && {
      demoAccountRequired: true,
      demoAccountName: account.email,
      demoAccountPassword: account.password,
    }),
  };
  if (current)
    await api('PATCH', `/v1/appStoreReviewDetails/${current.id}`, {
      type: 'appStoreReviewDetails',
      id: current.id,
      attributes,
    });
  else
    await api('POST', '/v1/appStoreReviewDetails', {
      type: 'appStoreReviewDetails',
      attributes,
      relationships: { appStoreVersion: to('appStoreVersions', version.id) },
    });
  console.log(`reviewer: notes${account ? ' and account' : ''}`);
}

export async function submit(api, app, { version: name, build: number, releaseType = 'MANUAL' }) {
  const version = (await versionsOf(api, app)).find(
    (item) => item.attributes.versionString === name,
  );
  if (!version || !EDITABLE.includes(stateOf(version)))
    throw Error(`Version ${name} is not ready to submit`);
  if (version.attributes.releaseType !== releaseType)
    throw Error(
      `Version ${name} would ${releaseType === 'MANUAL' ? '' : 'not '}release itself. Run fill first`,
    );
  const [build] = await api(
    'GET',
    `/v1/builds?filter[app]=${app.id}&filter[version]=${encodeURIComponent(number)}&filter[preReleaseVersion.version]=${encodeURIComponent(name)}`,
  );
  if (build?.attributes.processingState !== 'VALID')
    throw Error(`Build ${number} is ${build?.attributes.processingState ?? 'not there'}`);
  await api('PATCH', `/v1/appStoreVersions/${version.id}`, {
    type: 'appStoreVersions',
    id: version.id,
    relationships: { build: to('builds', build.id) },
  });
  const open = await api(
    'GET',
    `/v1/reviewSubmissions?filter[app]=${app.id}&filter[platform]=IOS&filter[state]=READY_FOR_REVIEW`,
  );
  const submission =
    open[0] ??
    (await api('POST', '/v1/reviewSubmissions', {
      type: 'reviewSubmissions',
      attributes: { platform: 'IOS' },
      relationships: { app: to('apps', app.id) },
    }));
  const items = await api('GET', `/v1/reviewSubmissions/${submission.id}/items`);
  if (!items.length)
    await api('POST', '/v1/reviewSubmissionItems', {
      type: 'reviewSubmissionItems',
      relationships: {
        reviewSubmission: to('reviewSubmissions', submission.id),
        appStoreVersion: to('appStoreVersions', version.id),
      },
    });
  const sent = await api('PATCH', `/v1/reviewSubmissions/${submission.id}`, {
    type: 'reviewSubmissions',
    id: submission.id,
    attributes: { submitted: true },
  });
  console.log(`version ${name}, build ${number}: ${sent.attributes.state}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      store: { type: 'string' },
      version: { type: 'string' },
      build: { type: 'string' },
      pictures: { type: 'string' },
      reviewer: { type: 'string' },
      'contact-from': { type: 'string' },
    },
  });
  const [command, bundle] = positionals;
  const { TUPA_ASC_KEY, TUPA_ASC_KEY_ID, TUPA_ASC_ISSUER } = process.env;
  if (!TUPA_ASC_KEY || !TUPA_ASC_KEY_ID || !TUPA_ASC_ISSUER)
    throw Error('Set TUPA_ASC_KEY, TUPA_ASC_KEY_ID and TUPA_ASC_ISSUER.');
  const required = { status: [], fill: ['store', 'version'], submit: ['version', 'build'] };
  if (!bundle || !required[command]?.every((name) => values[name]))
    throw Error('Use status, fill or submit as shown at the top of this file.');
  const api = connect({
    key: readFileSync(TUPA_ASC_KEY, 'utf8'),
    keyId: TUPA_ASC_KEY_ID,
    issuer: TUPA_ASC_ISSUER,
  });
  await { status, fill, submit }[command](api, await findApp(api, bundle), values);
}
