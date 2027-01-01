// Dependency-free so that release jobs can run the same checks before accessing signing keys.
import { existsSync, globSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseTexts, pictureLanguage } from '../ops/app-store-texts.mjs';

export const reservedPaths = new Set([
  'connect',
  'settings',
  'setup',
  'v1',
  'mcp',
  'assets',
  'sample',
  'oauth',
  'download',
  'health',
  'dist',
  'coverage',
]);

const locales = ['en-US', 'zh-Hans', 'zh-Hant', 'ja', 'ko', 'fr-FR', 'de-DE', 'es-ES'];
const languages = locales.map(pictureLanguage);
const generated = new Set(['node_modules', 'dist', '.tanstack', '.DS_Store', '.vite', 'coverage']);
const validName = /^[a-z][a-z0-9-]*$/;
const nonempty = (value) => typeof value === 'string' && value.trim().length > 0;
const entries = (folder) => readdirSync(folder).filter((name) => !generated.has(name));
const read = (file) => readFileSync(file, 'utf8');
const json = (file) => {
  try {
    return JSON.parse(read(file));
  } catch (error) {
    throw Error(`${file}: ${error.message}`, { cause: error });
  }
};
// Reject workspace name collisions before the generator writes any files.
for (const path of globSync([
  'server/package.json',
  'services/*/package.json',
  'packages/web/package.json',
  'packages/*/*/package.json',
])) {
  const { name, tupa } = json(path);
  // A service such as dev can have a different package name. Reserve both.
  if (tupa === false) reservedPaths.add(basename(dirname(path)));
  if (name?.startsWith('@tupa/')) reservedPaths.add(name.slice('@tupa/'.length));
}

export function checkWorkspace({ services = 'services', packages = 'packages' } = {}) {
  directory(packages, ['shared', 'web', 'apple', 'android']);
  for (const scope of entries(packages)) {
    const group = join(packages, scope);
    if (!lstatSync(group).isDirectory()) throw Error(`${group} must be a directory`);
    for (const name of entries(group)) {
      const path = join(group, name);
      if (lstatSync(path).isDirectory() && /^(app|app-ui|map-ui)$/.test(name))
        throw Error(`${path}: use core, ui, controls or map according to its responsibility`);
    }
  }
  for (const id of entries(services)) {
    const folder = join(services, id);
    if (
      !validName.test(id) ||
      !lstatSync(folder).isDirectory() ||
      json(join(folder, 'package.json')).tupa !== false
    )
      throw Error(`${folder} must be a service with tupa: false`);
  }
}

function requireFile(file) {
  const stat = lstatSync(file);
  if (!stat.isFile() || !stat.size) throw Error(`${file} must be a nonempty file`);
}
function directory(folder, allowed) {
  if (!lstatSync(folder).isDirectory()) throw Error(`${folder} must be a directory`);
  for (const name of entries(folder)) {
    const path = join(folder, name);
    if (lstatSync(path).isSymbolicLink() || !allowed.includes(name))
      throw Error(`Unexpected path ${path}`);
  }
}

function checkStore(store, ios) {
  directory(store, ['release.json', 'texts', 'pictures.json', 'review-notes.txt', 'google-play']);
  const required = ios === 'ready' || ios === 'released';
  const texts = join(store, 'texts');
  const files = locales.map((locale) => locale + '.md');
  if (required || existsSync(texts)) {
    directory(texts, files);
    for (const name of required ? files : entries(texts)) {
      const file = join(texts, name);
      try {
        const text = parseTexts(read(file));
        if (ios === 'released' && !text.whatsNew) throw Error("What's new is missing");
        if (ios === 'ready' && text.whatsNew)
          throw Error("Leave out What's new for the first version");
      } catch (error) {
        throw Error(`${file}: ${error.message}`, { cause: error });
      }
    }
  }
  const notes = join(store, 'review-notes.txt');
  if (required || existsSync(notes)) {
    const text = read(notes).trim();
    if (!text || text.length > 4000) throw Error(`${notes} needs 1 to 4000 characters`);
  }
  const file = join(store, 'pictures.json');
  if (!required && !existsSync(file)) return;
  const pictures = json(file)?.pictures;
  if (!Array.isArray(pictures) || !pictures.length) throw Error(`${file} needs pictures`);
  const names = new Set();
  for (const picture of pictures) {
    const { name, words } = picture ?? {};
    if (!nonempty(name) || !validName.test(name) || names.has(name))
      throw Error(`${file}: invalid or repeated picture name ${name}`);
    names.add(name);
    for (const language of languages) {
      const lines = words?.[language];
      if (!Array.isArray(lines) || lines.length !== 2 || !lines.every(nonempty))
        throw Error(`${file}: ${name} needs two lines in ${language}`);
    }
    if (Object.keys(words).length !== languages.length)
      throw Error(`${file}: ${name} has an unknown language`);
  }
}

/** The folder is the app ID. The root app aggregates the other apps' samples. */
export function checkProduct(folder, { id = basename(folder), release } = {}) {
  if (reservedPaths.has(id) && id !== 'sample') throw Error(`${folder}: reserved app path`);
  const { name, tupa } = json(join(folder, 'package.json'));
  if (
    !validName.test(id) ||
    name !== '@tupa/' + id ||
    !nonempty(tupa?.name) ||
    tupa.path !== (id === 'home' ? undefined : id)
  )
    throw Error(`${folder}/package.json: expected @tupa/${id} and the matching tupa path and name`);
  for (const lang of ['en', 'zh-Hans'])
    if (!nonempty(tupa.about?.[lang]))
      throw Error(`${folder}/package.json: missing tupa.about.${lang}`);
  const files = ['APP.md', 'package.json', 'tsconfig.json', 'vite.config.ts'];
  directory(folder, [
    ...files,
    'web',
    'shared',
    'public',
    'flows',
    'store',
    'ios',
    'android',
    'scripts',
  ]);
  const web = join(folder, 'web');
  const modules = ['core', 'ui', 'routes'];
  directory(web, [...modules, 'router.tsx', 'routeTree.gen.ts', 'styles.css']);
  for (const name of modules) {
    const path = join(web, name);
    if (!lstatSync(path).isDirectory()) throw Error(`${path} must be a directory`);
  }
  for (const file of [
    ...files,
    'web/router.tsx',
    'public/icon.svg',
    'public/icon-180.png',
    'public/icon-512.png',
    ...languages.map((lang) => 'shared/messages/' + lang + '.json'),
    ...(id === 'home' ? [] : ['shared/samples.en.json', 'shared/samples.zh-Hans.json']),
  ])
    requireFile(join(folder, file));
  if (
    !entries(join(folder, 'flows')).some(
      (file) => file.endsWith('.yaml') && lstatSync(join(folder, 'flows', file)).isFile(),
    )
  )
    throw Error(`${folder}/flows needs a flow`);
  const store = join(folder, 'store');
  const config = join(store, 'release.json');
  const policy = json(config);
  const stages = {
    web: ['development', 'ready'],
    ios: [null, 'development', 'ready', 'released'],
    android: [null, 'development', 'ready', 'beta', 'released'],
    afterApproval: ['manual', 'automatic'],
  };
  for (const [field, values] of Object.entries(stages))
    if (!values.includes(policy?.[field])) throw Error(`${config}: invalid or missing ${field}`);
  for (const field of Object.keys(policy))
    if (!Object.hasOwn(stages, field)) throw Error(`${config}: unknown ${field}`);
  for (const platform of ['ios', 'android']) {
    if (existsSync(join(folder, platform)) !== Boolean(policy[platform]))
      throw Error(`${config}: ${platform} must match its directory`);
  }
  if (
    release &&
    (!['ios', 'android', 'web'].includes(release) ||
      !policy[release] ||
      policy[release] === 'development')
  )
    throw Error(`${config}: ${release} is absent or in development`);
  if (policy.ios) {
    const projects = entries(join(folder, 'ios')).filter((name) => name.endsWith('.xcodeproj'));
    if (projects.length !== 1) throw Error(`${folder}/ios needs one Xcode project`);
    const source = read(join(folder, 'ios', projects[0], 'project.pbxproj'));
    const ids = [...source.matchAll(/PRODUCT_BUNDLE_IDENTIFIER = "?([\w.-]+)"?;/g)];
    if (!ids.length || ids.some((match) => match[1] !== 'one.tupa.' + id))
      throw Error(`${folder}/ios: expected bundle ID one.tupa.${id}`);
    requireFile(join(folder, 'ios', basename(projects[0], '.xcodeproj'), 'Info.plist'));
  }
  let android;
  if (policy.android) {
    android = 'one.tupa.' + id.replaceAll('-', '');
    const gradle = read(join(folder, 'android/app/build.gradle.kts'));
    if (/applicationId = "([^"]+)"/.exec(gradle)?.[1] !== android)
      throw Error(`${folder}/android: expected applicationId ${android}`);
    requireFile(join(folder, 'android/gradlew'));
    requireFile(join(folder, 'android/app/src/main/AndroidManifest.xml'));
  }
  checkStore(store, policy.ios);
  return { id, android, policy };
}

export function checkApps({ apps = 'apps', app, release } = {}) {
  if (release && !app) throw Error('A release requires an app ID.');
  checkWorkspace();
  const products = [];
  const seen = new Set();
  const errors = [];
  for (const id of entries(apps)) {
    const folder = join(apps, id);
    if (!lstatSync(folder).isDirectory()) {
      if (id !== 'CLAUDE.md') errors.push(`Unexpected path ${folder}`);
      continue;
    }
    try {
      if (id === 'sample') throw Error('The sample ID is reserved for the template.');
      const item = checkProduct(folder, { release: id === app ? release : undefined });
      if (item.android && seen.has(item.android))
        throw Error(`${folder}: duplicate applicationId ${item.android}`);
      if (item.android) seen.add(item.android);
      products.push(item);
    } catch (error) {
      errors.push(error.message);
    }
  }
  if (app && !products.some((item) => item.id === app) && !errors.length)
    errors.push(`No valid app named ${app}`);
  if (!errors.length && !products.some((item) => item.id === 'home'))
    errors.push('Missing root application apps/home.');
  if (errors.length) throw Error(errors.join('\n'));
  const template = checkProduct('scripts/new-app/template', { id: 'sample' });
  if (
    ['web', 'ios', 'android'].some((name) => template.policy[name] !== 'development') ||
    template.policy.afterApproval !== 'manual'
  )
    throw Error(
      'The template must start in development on all three platforms with manual approval.',
    );
  return products;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);
    const releasing = args[0] === '--release';
    if (releasing) args.shift();
    const [app, release] = args;
    if (releasing ? args.length !== 2 || !app || !release : args.length > 1)
      throw Error('Use pnpm check:apps [app] or pnpm check:release <app> <ios|android|web>');
    const products = checkApps({ app, release });
    console.log(`Checked ${products.length} apps and the new-app template.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
