// The sites of Tupa, in the order in which they go out, and which files change each of them.
const SHARED = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.nvmrc'];
/** What the website and the demo count with. */
const COUNTING = 'services/counts/src/client.ts';
const WEB_APPS = [
  'packages/',
  'server/web/',
  'scripts/build-web.mjs',
  'scripts/release.mjs',
  'scripts/release/guards.mjs',
  'scripts/release/status.mjs',
  'scripts/release/targets.mjs',
  'scripts/release/request.mjs',
  'scripts/release/web.mjs',
  'scripts/build/web-app.ts',
  'scripts/build/version.mjs',
  'scripts/build/web-assets.mjs',
];

/** Files that never reach a site: tests, guides, the apps for phones and tools of the design. */
const ELSEWHERE =
  /\.(test\.tsx?|swift|kt|kts)$|^apps\/[^/]+\/(ios|android|flows|store)\/|^packages\/(android\/|web\/controls-preview\/|shared\/(scenes\/apple\/|design\/.*\.md$))/;
const isWebApp = (path) => path.startsWith('apps/');
/** The list of apps on the website names every app and shows its icon. */
const isInList = (path) => /^apps\/[^/]+\/(package\.json|public\/icon\.svg)$/.test(path);
const server = (path) => path.startsWith('server/') || path === 'scripts/deploy.mjs';

export const targets = {
  site: {
    worker: 'tupa-site',
    origin: 'https://tupa.one',
    run: ['scripts/deploy/site.mjs', 'deploy'],
    from: [
      ...SHARED,
      ...[
        'services/site/',
        'packages/shared/design/',
        'packages/web/controls/',
        'packages/shared/scenes/',
        COUNTING,
        'docs/operate/agent-setup.md',
        'scripts/deploy/site.mjs',
      ],
    ],
    alsoFrom: isInList,
    // `shell` is the start page of the build. The site has to show it after the release.
    build: ['pnpm', '--filter', '@tupa/site', 'build'],
    shell: 'services/site/dist/index.html',
    /** Address, status and a word in the answer. */
    pages: [
      ['/setup.md', 200, 'Tupa'],
      ['/install', 200, 'Tupa'],
      ['/docs/install', 200, 'Tupa'],
      ['/apps', 200, 'Trip'],
      ['/privacy', 200, 'Tupa'],
      ['/i', 200, 'Tupa'],
      ['/no-such-page', 404, 'Tupa'],
      ['/.well-known/apple-app-site-association', 200, 'one.tupa.trip'],
      ['/.well-known/assetlinks.json', 200, 'one.tupa.trip'],
      // Without a question it says no. That it answers at all shows that the earlier Worker is there.
      ['/api/photos', 404, ''],
    ],
  },
  demo: {
    worker: 'tupa-demo',
    origin: 'https://demo.tupa.one',
    // It builds the apps itself.
    run: ['scripts/deploy/demo.mjs', 'deploy'],
    // The code of the server runs in it, in the browser of the visitor.
    from: [
      ...[...SHARED, ...WEB_APPS, 'server/', COUNTING],
      ...['services/demo/', 'scripts/deploy/demo.mjs', 'scripts/build/demo-libraries.mjs'],
    ],
    alsoFrom: isWebApp,
    shell: 'dist/demo/index.html',
    pages: [
      ['/trip/', 200, 'Trip'],
      // No file has this address, so the Worker answers with the page of the app.
      ['/trip/any-trip', 200, 'Trip'],
      ['/sw.js', 200, 'tupa'],
      ['/no-such-file.js', 404, ''],
    ],
  },
  sandbox: {
    worker: 'tupa-sandbox',
    origin: 'https://sandbox.tupa.one',
    run: ['scripts/deploy.mjs'],
    // Its accounts, records and keys stay: no key is passed on, and Cloudflare keeps those it has.
    env: { TUPA_CLOUD_NAME: 'tupa-sandbox', TUPA_BUCKET: 'tupa-sandbox' },
    from: [...SHARED, ...WEB_APPS],
    alsoFrom: (path) => isWebApp(path) || server(path),
    build: ['node', 'scripts/build-web.mjs'],
    shell: 'dist/web/index.html',
    pages: [
      ['/trip/', 200, 'Trip'],
      ['/health', 200, 'tupa-cloud'],
    ],
  },
  dev: {
    worker: 'tupa-dev',
    origin: 'https://dev.tupa.one',
    run: ['scripts/deploy/dev-site.mjs', 'deploy'],
    // Its pages come from the workflow Report.
    from: [
      'services/dev/src/worker/',
      // It says which runs stay.
      'services/dev/src/report.ts',
      'scripts/deploy/dev-site.mjs',
    ],
    pages: [['/data/index.json', 200, '']],
  },
  /** Adds up what visitors press on the website and in the demo. */
  counts: {
    worker: 'tupa-counts',
    origin: 'https://counts.tupa.one',
    run: ['scripts/deploy/counts.mjs', 'deploy'],
    from: ['services/counts/', 'scripts/deploy/counts.mjs'],
    build: ['pnpm', '--filter', '@tupa/counts', 'build'],
    shell: 'services/counts/dist/index.html',
    pages: [
      ['/count', 404, ''],
      // The sums are for the owner only.
      ['/data', 401, ''],
    ],
  },
  /** Passes on what ChatGPT asks to the server of each person. The rest of the host is another Worker. */
  relay: {
    worker: 'tupa-relay',
    origin: 'https://mcp.tupa.one',
    run: ['scripts/deploy/relay.mjs', 'deploy'],
    from: [...SHARED, 'packages/', 'services/relay/', 'scripts/deploy/relay.mjs'],
    build: ['pnpm', '--filter', '@tupa/relay', 'build'],
    pages: [
      ['/my/', 200, 'Tupa'],
      ['/my/mcp', 401, 'unauthorized'],
      ['/.well-known/oauth-authorization-server/my', 200, 'https://mcp.tupa.one/my'],
      // The Trip connector still answers beside it.
      ['/', 200, 'MCP server'],
    ],
  },
  /** Where reviewers of the App Store sign in. A push during a review must not change it. */
  review: {
    worker: 'tupa-review',
    origin: 'https://review.tupa.one',
    guard: 'apple',
    run: ['scripts/deploy.mjs'],
    env: { TUPA_CLOUD_NAME: 'tupa-review', TUPA_BUCKET: 'tupa-review' },
    from: [...SHARED, ...WEB_APPS],
    alsoFrom: (path) => isWebApp(path) || server(path),
    build: ['node', 'scripts/build-web.mjs'],
    shell: 'dist/web/index.html',
    pages: [
      ['/trip/', 200, 'Trip'],
      ['/health', 200, 'tupa-cloud'],
    ],
  },
  /** The personal server requires a healthy sandbox and a D1 recovery point. */
  my: {
    worker: 'tupa-cloud-dev',
    origin: 'https://my.tupa.one',
    guard: 'recovery',
    run: ['scripts/deploy.mjs'],
    env: {
      TUPA_CLOUD_NAME: 'tupa-cloud-dev',
      TUPA_BUCKET: 'tupa-cloud-assets-dev',
      TUPA_CLOUDFLARE_AI: 'on',
      TUPA_CONNECT_PAGE: 'https://my.tupa.one/connect',
    },
    from: [...SHARED, ...WEB_APPS],
    alsoFrom: (path) => isWebApp(path) || server(path),
    build: ['node', 'scripts/build-web.mjs'],
    shell: 'dist/web/index.html',
    pages: [
      ['/trip/', 200, 'Trip'],
      ['/health', 200, 'tupa-cloud'],
    ],
  },
};

/** Whether one of these files changes the site. */
export const affects = ({ from, alsoFrom }, files) =>
  files.some(
    (path) =>
      !ELSEWHERE.test(path) &&
      (from.some((start) => (start.endsWith('/') ? path.startsWith(start) : path === start)) ||
        alsoFrom?.(path)),
  );
