// The one place that says which parts of Tupa a change can break. `pnpm verify`, both workflows and the
// films ask it. The guide is docs/build/repository.md, "Check a change".
//
// Nobody lists apps or packages here. An app is known by its folder, and what it is built from by its
// package.json. Whatever no rule knows counts as a change of everything.
import { execFileSync } from 'node:child_process';
import { globSync, readFileSync } from 'node:fs';
import { dirname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const TEMPLATE = 'scripts/new-app/template';

/** Every package with the ones it is built from, and the apps of each platform. */
export function readProjects() {
  const manifests = globSync([
    'server/package.json',
    '{apps,services}/*/package.json',
    'packages/web/package.json',
    'packages/*/*/package.json',
    `${TEMPLATE}/package.json`,
  ])
    .map((path) => path.split(sep).join('/'))
    .toSorted();
  const projects = manifests.map((path) => {
    const { name, tupa, dependencies, devDependencies } = JSON.parse(readFileSync(path, 'utf8'));
    return {
      folder: dirname(path),
      name,
      needs: Object.keys({ ...dependencies, ...devDependencies }),
      // `false` marks what no server serves, such as the website.
      isApp: tupa !== false && /^(apps|scripts)\//.test(path),
    };
  });
  const having = (folder) =>
    globSync([`apps/*/${folder}`, `${TEMPLATE}/${folder}`])
      .map((path) => dirname(path).split(sep).join('/'))
      .toSorted();
  return { projects, android: having('android'), ios: having('ios') };
}

/** An app as the checks call it: `trip`, or `sample` for the start of a new one. */
export const nameOf = (folder) => (folder === TEMPLATE ? 'sample' : folder.split('/')[1]);

const EVERYTHING = { backend: true, web: 'all', android: 'all', ios: 'all' };
/** What all apps with screens share, on every platform. */
const FRONTEND = { web: 'all', android: 'all', ios: 'all' };

/*
 * The first rule that fits says what a file is about. `web` names folders of apps and of the two
 * websites, of which `apps` leaves out the one at tupa.one. `uses` is a package whose users are looked
 * up, `tests` a folder of which only the unit tests run, and `tools` stands for the tests of the scripts.
 */
const RULES = [
  [
    /^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|tsconfig\.base\.json|vite\.config\.ts|\.nvmrc|scripts\/build\/version\.mjs|scripts\/build\.mjs|scripts\/verify\/changes\.mjs)$/,
    EVERYTHING,
  ],
  // Nothing runs these.
  [/^(LICENSE|THIRD_PARTY\.md|\.gitignore|\.gitattributes|\.editorconfig)$/, {}],
  [/^(\.github\/workflows|scripts\/release\/store|apps\/[^/]+\/store)\//, { tools: true }],
  [/^(\.github|scripts\/hooks)\//, {}],
  [/^docs\/operate\/agent-setup\.md$/, { web: ['services/site', 'services/dev'] }],
  // The site for developers is made from the guides and checks their links.
  [
    /^docs\/|^(?!(?:apps|services)\/[^/]+\/|scripts\/new-app\/template\/).*\.md$/,
    { web: ['services/dev'] },
  ],

  // The web client exports three modules from one workspace manifest.
  [/^packages\/web\/(core|ui|map)\/.*\.test\.tsx?$/, { tests: 'packages/web' }],
  [/^packages\/web\/((core|ui|map)\/|[^/]+\.json$)/, { uses: 'packages/web' }],
  [/^packages\/shared\/design\/.*\.test\.tsx?$/, { tests: 'packages/shared/design' }],
  [/^packages\/shared\/design\//, FRONTEND],
  // A test of its own changes nothing that a person sees.
  [
    /^((?:apps|services)\/[^/]+|packages\/[^/]+\/[^/]+|scripts\/new-app\/template)\/.*\.test\.tsx?$/,
    (folder) => ({ tests: folder }),
  ],
  [/^(apps\/[^/]+|scripts\/new-app\/template)\/ios\//, (app) => ({ ios: [app] })],
  [/^(apps\/[^/]+|scripts\/new-app\/template)\/android\//, (app) => ({ android: [app] })],
  // The browser and Apple clients read the same data files.
  [/^packages\/shared\/(cities|upload-formats)\//, { ...FRONTEND, android: [] }],
  [
    /^(apps\/[^/]+|scripts\/new-app\/template)\/shared\//,
    // Its texts are compared between the languages there.
    (app) => ({ web: [app], android: [app], ios: [app], tests: 'packages/web' }),
  ],
  // The public demo is a server for all of them.
  [/^services\/demo\/|^scripts\/build\/(demo-libraries\.mjs|web-app\.ts)$/, { web: 'apps' }],
  // The website and the demo count with it.
  [/^services\/counts\/src\/client\.ts$/, { web: 'all' }],
  // The site for developers lists them.
  [/^(apps\/[^/]+)\/flows\//, (app) => ({ web: [app, 'services/dev'] })],
  // The website lists every app with its icon.
  [
    /^(apps\/[^/]+)\/(package\.json|public\/icon\.svg)$/,
    (app) => ({ web: [app, 'services/site'] }),
  ],
  // scripts/ops/app-status.mjs uses it too.
  [/^services\/dev\/src\/worker\/store\.ts$/, { web: ['services/dev'], tools: true }],
  [/^((?:apps|services)\/[^/]+)\//, (app) => ({ web: [app] })],
  [/^scripts\/new-app\//, { web: [TEMPLATE], tools: true }],

  // Editing generated native output alone must also run the source consistency check.
  [
    /^packages\/(shared\/sync-core\/|(android|apple)\/.*\/(SyncPlan(Tests?)?|HistorySQL|PersonalTypes)\.(kt|swift)$)/,
    { uses: 'packages/web', android: 'all', ios: 'all' },
  ],
  [/^packages\/android\//, { android: 'all' }],
  [/^packages\/apple\//, { ios: 'all' }],
  [/^packages\/shared\/scenes\/apple\//, { android: 'all', ios: 'all' }],
  [/^(packages\/shared\/messages)\//, (uses) => ({ uses, android: 'all', ios: 'all' })],
  [/^(packages\/[^/]+\/[^/]+)\//, (uses) => ({ uses })],

  [/^(server|conformance|examples)\//, { backend: true }],
  [/^(Dockerfile|\.dockerignore|\.env\.example|compose[\w.]*\.yaml)$/, { backend: true }],
  [/^scripts\/deploy\/site\.mjs$/, { web: ['services/site'] }],
  [/^scripts\/deploy\/dev-site\.mjs$/, { web: ['services/dev'] }],
  [/^scripts\/(deploy\/|release(\/|\.mjs))/, { tools: true }],
  [/^scripts\/ops\/(app-status|app-store|main-status)\b/, { tools: true }],
  [/^scripts\/(ops|start|app-kit)\//, { backend: true }],
  [/^scripts\/(deploy|setup|start|tupa|build\/web-assets)\.mjs$/, { backend: true }],

  [/^scripts\/verify\/(browser|crossing|quiet|scroll|speed)\.mjs$/, { web: 'all' }],
  [/^scripts\/verify\/serve\.mjs$/, { web: 'all', tools: true }],
  [/^scripts\/verify\/serve\.test\.mjs$/, { tools: true }],
  // What no check of a page or of the server uses.
  [
    /^scripts\/verify\/(affected|animations|apps|container|film|phone-cache|phone-flows|plan|report|aws-install|speed-phone|workflows)\b/,
    { tools: true },
  ],
  [/^scripts\/verify\/website\.mjs$/, { web: ['services/site'] }],
  [/^scripts\/verify\/dev-pages\.mjs$/, { web: ['services/dev'] }],
  [
    /^scripts\/verify\/((abilities|app|assistant|buttons|demo|flows|motion-rules|screen-rules|screens|server-model)\.mjs$)|^scripts\/build-web\.mjs$/,
    { web: 'apps' },
  ],
  [
    /^scripts\/verify\/(.*\.py$|fixtures\/|(adapter-bridge|copies|copy-drives|memory-smoke|mixed-sdk|recovery-d1-smoke|retrieval-bridge|roundtrip|smoke|sqlite-scale|synthetic-data)\b)/,
    { backend: true },
  ],
];

/**
 * What to check after a change of these files, or of everything without them:
 *
 * - `backend`: the server and its protocol, `tools`: the tests of the scripts
 * - `web`: names of the apps in a browser, `site` and `dev`: the two websites
 * - `demo`: names of the apps whose pages have to open against the server
 * - `android`, `ios`: folders of the apps for phones
 * - `tests`: folders with unit tests of the frontend
 * - `unknown`: files that no rule knows, which is why everything runs
 */
export function affected(files, { projects, android, ios } = readProjects()) {
  const known = new Map(projects.map((one) => [one.folder, one]));
  const isPlace = (folder) => /^(apps|services|scripts)\//.test(folder);
  const all = { web: projects.map(({ folder }) => folder).filter(isPlace), android, ios };
  /** The demo runs every app. The site for developers uses the server of the demo. */
  const apps = all.web.filter((one) => one !== 'services/site');
  const found = { web: new Set(), android: new Set(), ios: new Set() };
  const tests = new Set();
  const unknown = [];
  const ofServer = serverPackages({ projects });
  let backend = false;
  let tools = false;

  /** A package with everything that is built from it, step by step. */
  const usersOf = (folder) => {
    const users = new Set([folder]);
    for (const user of users)
      for (const { folder, needs } of projects)
        if (needs.includes(known.get(user).name)) users.add(folder);
    return [...users];
  };
  const effectOf = (file) => {
    for (const [pattern, rule] of RULES) {
      const match = pattern.exec(file);
      if (!match) continue;
      if (typeof rule !== 'function') return rule;
      const effect = rule(match[1]);
      // Without a package.json it is not known yet, or not there any more.
      const named = [effect.tests, effect.uses, ...(effect.web ?? [])].filter(Boolean);
      return named.every((folder) => known.has(folder)) ? effect : undefined;
    }
  };

  for (const file of files ?? ['package.json']) {
    const effect = effectOf(file) ?? EVERYTHING;
    if (!effectOf(file)) unknown.push(file);
    backend ||= !!effect.backend;
    tools ||= !!effect.tools;
    for (const [kind, folders] of Object.entries(found))
      for (const one of { all: all[kind], apps }[effect[kind]] ?? effect[kind] ?? [])
        folders.add(one);
    if (effect.tests) {
      if (ofServer.includes(effect.tests)) backend = true;
      else tests.add(effect.tests);
    }
    if (effect === FRONTEND || effect === EVERYTHING)
      for (const { folder } of projects) if (!isPlace(folder)) tests.add(folder);
    for (const user of effect.uses ? usersOf(effect.uses) : []) {
      if (user === 'server') backend = true;
      // Every page of an app opens in the demo.
      if (user === 'services/demo') for (const one of apps) found.web.add(one);
      (isPlace(user) ? found.web : tests).add(user);
    }
  }
  tests.delete('server');
  // The rules of the design, the demo and the site for developers look at every app.
  if (tests.size || Object.values(found).some(({ size }) => size))
    tests.add('packages/shared/design');
  if (found.web.size)
    for (const one of [...found.web, 'services/demo', 'services/dev']) tests.add(one);

  const web = all.web.filter((one) => found.web.has(one) && known.get(one).isApp).map(nameOf);
  return {
    backend,
    tools: tools || backend,
    web,
    // The home page and the start of every new app stand for all others here, so that this stays short.
    demo: backend ? [...new Set([...web, 'home', 'sample'])] : web,
    site: found.web.has('services/site'),
    dev: found.web.has('services/dev'),
    android: android.filter((one) => found.android.has(one)),
    ios: ios.filter((one) => found.ios.has(one)),
    tests: [...tests].toSorted(),
    unknown,
  };
}

/** The packages that the server is built from. Their tests belong to those of the backend. */
export function serverPackages({ projects } = readProjects()) {
  const parts = new Set(['server']);
  for (const part of parts)
    for (const { folder, name } of projects)
      if (projects.find((one) => one.folder === part).needs.includes(name)) parts.add(folder);
  return [...parts].filter((folder) => folder !== 'server').toSorted();
}

/** In a few words, for people. */
export const describe = ({ backend, web, site, dev, android, ios }) =>
  [
    backend && 'server',
    ...web,
    site && 'website',
    dev && 'site for developers',
    ...android.map((folder) => `${nameOf(folder)} for Android`),
    ...ios.map((folder) => `${nameOf(folder)} for iPhone`),
  ].filter(Boolean);

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 2 ** 28 }).trim();
/** The files that differ from a commit, with those that are not committed yet. */
export const changedSince = (commit) =>
  [
    git('diff', '--name-only', '--no-renames', commit),
    git('ls-files', '--others', '--exclude-standard'),
  ]
    .flatMap((list) => list.split('\n'))
    .filter(Boolean);

// So that a workflow can ask: node scripts/verify/affected.mjs <commit> prints it as JSON.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(
    JSON.stringify(affected(process.argv[2] ? changedSince(process.argv[2]) : undefined), null, 2),
  );
