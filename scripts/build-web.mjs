// Builds every web app into dist/web, where the server looks for them. An app
// names its path in package.json: "tupa": { "path": "trip", "name": "Trip" }.
// Optional `names` and `about` hold the name and one sentence for each language. `share` is the page
// that takes what a phone shares with the app.
// The one without a path answers at the root. `"tupa": false` marks a website that no server serves.
// With names of folders in apps it builds only these, such as `home trip`.
// With --demo it builds the public demo into dist/demo instead: the same apps, and a server that runs
// in the browser of the visitor. See docs/operate/demo.md.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { version } from './build/version.mjs';

const demo = process.argv.includes('--demo');
const chosen = process.argv.slice(2).filter((one) => !one.startsWith('--'));
const build = String(Date.now());
const revision = version();
const output = resolve(demo ? 'dist/demo' : 'dist/web');
const apps = readdirSync('apps', { withFileTypes: true })
  .filter(
    (entry) =>
      entry.isDirectory() &&
      (!chosen.length || chosen.includes(entry.name)) &&
      existsSync(join('apps', entry.name, 'vite.config.ts')),
  )
  .flatMap(({ name }) => {
    const folder = join('apps', name);
    const { tupa } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
    return tupa === false ? [] : [{ folder, ...tupa }];
  });
const paths = apps.map(({ path }) => path ?? '');
if (new Set(paths).size !== paths.length) throw Error('Two web apps use the same path.');
if (!paths.every((path) => /^([a-z][a-z0-9-]*)?$/.test(path)))
  throw Error('Use lowercase letters, digits and hyphens in the path of a web app.');

/**
 * Runs first in every page. For some seconds after a release a page can be there before its files, and
 * would stay bare. It loads again a few times, as the website does in arrive.js.
 */
function untilComplete() {
  let isBare = false;
  const name = 'tupa.incomplete';
  const onFail = ({ target }) => {
    const file = target?.src || target?.href;
    if (isBare || !/^(LINK|SCRIPT)$/.test(target?.tagName) || !file?.includes('/assets/')) return;
    isBare = true;
    try {
      const again = Number(sessionStorage.getItem(name));
      if (again >= 5 || !navigator.onLine) return;
      sessionStorage.setItem(name, String(again + 1));
      setTimeout(() => location.reload(), 700 * (again + 1));
    } catch {
      // Without a memory it could go on forever.
    }
  };
  addEventListener('error', onFail, true);
  addEventListener('load', () => {
    removeEventListener('error', onFail, true);
    try {
      if (!isBare) sessionStorage.removeItem(name);
    } catch {}
  });
}

rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
for (const { folder, path = '', name = 'Tupa', share } of apps) {
  const { status } = spawnSync(
    process.execPath,
    [
      resolve('node_modules/vite/bin/vite.js'),
      'build',
      // A page that breaks looks up where in the code it was. Nobody else loads these files.
      ...(demo ? [] : ['--sourcemap', 'hidden']),
    ],
    {
      cwd: folder,
      stdio: 'inherit',
      env: { ...process.env, VITE_TUPA_DEMO: demo ? build : '' },
    },
  );
  if (status !== 0) throw Error(`Could not build ${folder}.`);
  const built = join(folder, 'dist/client');
  if (!existsSync(join(built, 'index.html'))) throw Error(`${folder} has no index.html.`);
  cpSync(built, join(output, path), { recursive: true });
  // Only the places are needed, because the code itself is public. It makes them a third as large.
  for (const file of readdirSync(join(output, path, 'assets'))) {
    if (!file.endsWith('.map')) continue;
    const map = join(output, path, 'assets', file);
    const { sources, mappings } = JSON.parse(readFileSync(map, 'utf8'));
    writeFileSync(map, JSON.stringify({ version: 3, sources, names: [], mappings }));
  }
  // In the page, not in the code, so that the browser keeps the files that did not change.
  const page = join(output, path, 'index.html');
  writeFileSync(
    page,
    readFileSync(page, 'utf8')
      .replace(
        '</title>',
        () =>
          `</title><meta name="tupa-version" content="${revision}"/><meta name="tupa-app" content="${path || 'home'}"/>`,
      )
      .replace('<head>', () => `<head><script>(${untilComplete})()</script>`),
  );
  // Lets a phone keep the app on its home screen, where it opens without the bars of the browser.
  // Signing in and the start page belong to every app, so none leaves its window for them.
  const base = path ? `/${path}/` : '/';
  writeFileSync(
    join(output, path, 'app.webmanifest'),
    JSON.stringify({
      id: base,
      name,
      short_name: name,
      start_url: base,
      scope: '/',
      display: 'standalone',
      background_color: '#eaece7',
      theme_color: '#eaece7',
      icons: [
        { src: `${base}icon-512.png`, sizes: '512x512', type: 'image/png' },
        { src: `${base}icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        { src: `${base}icon.svg`, sizes: 'any', type: 'image/svg+xml' },
      ],
      // On Android the app then stands in the list that “Share” opens.
      ...(share && {
        share_target: {
          action: base + share,
          method: 'GET',
          params: { title: 'title', text: 'text', url: 'url' },
        },
      }),
    }),
  );
}
// One inventory per deployment, independent of the website and the mobile store status.
writeFileSync(
  join(output, 'web-apps.json'),
  JSON.stringify({ version: revision, apps: paths.map((path) => path || 'home') }),
);
// The home page lists these.
const installed = apps
  .filter(({ path }) => path)
  // What a day begins with stands first. An app that says nothing comes after them, by its name.
  .sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.path.localeCompare(b.path))
  .map(({ path, name, names, about }) => ({ path, name, names, about }));
writeFileSync(join(output, 'apps.json'), JSON.stringify(installed));

if (demo) {
  // A link to the demo shows a card where people post it. Nobody posts a link to their own server.
  const origin = process.env.TUPA_ORIGIN ?? 'https://demo.tupa.one';
  const attribute = (text) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  for (const { path, name, about } of apps) {
    const own = `services/demo/public/preview-${path}.jpg`;
    const picture = path && existsSync(own) ? `preview-${path}.jpg` : 'preview.jpg';
    const card = {
      'og:type': 'website',
      'og:url': `${origin}/${path ? `${path}/` : ''}`,
      'og:title': path ? `Tupa ${name}, to try in your browser` : 'Tupa, to try in your browser',
      'og:description': `${path && about?.en ? about.en : 'Your trips, photos and papers on a server of your own.'} Look around without an account. Everything in this demo is made up.`,
      'og:image': `${origin}/${picture}`,
      'og:image:width': '1200',
      'og:image:height': '630',
    };
    const tags = [
      `<meta name="description" content="${attribute(card['og:description'])}"/>`,
      ...Object.entries(card).map(
        ([key, text]) => `<meta property="${key}" content="${attribute(text)}"/>`,
      ),
      '<meta name="twitter:card" content="summary_large_image"/>',
    ].join('');
    const file = join(output, path ?? '', 'index.html');
    const page = readFileSync(file, 'utf8');
    if (!page.includes('</title>')) throw Error(`${file} has no title.`);
    writeFileSync(
      file,
      page.replace('</title>', () => `</title>${tags}`),
    );
  }
  // The server of the demo is the service worker of the site.
  for (const mode of ['production', 'pdf']) {
    const { status } = spawnSync(
      process.execPath,
      [
        resolve('node_modules/vite/bin/vite.js'),
        'build',
        ...['--mode', mode, '--outDir', output, '--emptyOutDir', 'false'],
      ],
      { cwd: 'services/demo', stdio: 'inherit', env: { ...process.env, VITE_TUPA_DEMO: build } },
    );
    if (status !== 0) throw Error('Could not build the server of the demo.');
  }
  // Not at the top: the container of a real server is built without this file.
  const { prepareDemo } = await import('./build/demo-libraries.mjs');
  const welcome = await prepareDemo({ output, build });
  for (const path of paths) {
    const file = join(output, path, 'index.html');
    // Not before the styles, so that the words never show without them.
    const page = readFileSync(file, 'utf8').replace(
      '</head>',
      () => `<script>${welcome}</script></head>`,
    );
    writeFileSync(file, page);
  }
} else {
  // What the browser keeps, so the apps open without a connection.
  const all = readdirSync(output, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.endsWith('.map'))
    .map((entry) => relative(output, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .toSorted();
  const lists = { apps: {}, large: {} };
  for (const path of paths) {
    const own = all.filter((file) =>
      path
        ? file.startsWith(`${path}/`)
        : !paths.some((other) => other && file.startsWith(`${other}/`)),
    );
    // The pictures of the samples are for someone who has no server yet, not for every device of a person.
    const files = own.filter(
      (file) =>
        file !== (path ? `${path}/index.html` : 'index.html') &&
        !file.startsWith(`${path}/samples/`),
    );
    // The start page shows them all, also those that nobody opened here yet.
    const icons = path
      ? []
      : all.filter((file) => paths.some((other) => other && file === `${other}/icon.svg`));
    const isLarge = (file) => statSync(join(output, file)).size > 1_200_000;
    lists.apps[path] = [...files.filter((file) => !isLarge(file)), ...icons].map(
      (file) => `/${file}`,
    );
    lists.large[path] = files.filter(isLarge).map((file) => `/${file}`);
  }
  let worker = readFileSync('packages/web/account/src/offline/worker.js', 'utf8');
  for (const [name, list] of Object.entries(lists)) {
    if (!worker.includes(`const ${name} = {};`)) throw Error(`The worker has no list ${name}.`);
    worker = worker.replace(
      `const ${name} = {};`,
      () => `const ${name} = ${JSON.stringify(list)};`,
    );
  }
  // A page can change without a new file name, and has to be fetched again then too.
  const pages = createHash('sha256');
  for (const path of paths) pages.update(readFileSync(join(output, path, 'index.html')));
  writeFileSync(join(output, 'sw.js'), `${worker}// ${pages.digest('hex')}\n`);
}
