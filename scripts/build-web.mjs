// Builds every web app into dist/web, where the server looks for them. An app
// names its path in package.json: "tupa": { "path": "trip", "name": "Trip" }.
// Optional `names` and `about` hold the name and one sentence for each language.
// The one without a path answers at the root. `"tupa": false` marks a website that no server serves.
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

const demo = process.argv.includes('--demo');
const build = String(Date.now());
const output = resolve(demo ? 'dist/demo' : 'dist/web');
const apps = readdirSync('apps', { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(join('apps', entry.name, 'vite.config.ts')))
  .flatMap(({ name }) => {
    const folder = join('apps', name);
    const { tupa } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
    return tupa === false ? [] : [{ folder, ...tupa }];
  });
const paths = apps.map(({ path }) => path ?? '');
if (new Set(paths).size !== paths.length) throw Error('Two web apps use the same path.');
if (!paths.every((path) => /^([a-z][a-z0-9-]*)?$/.test(path)))
  throw Error('Use lowercase letters, digits and hyphens in the path of a web app.');

rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
for (const { folder, path = '', name = 'Tupa' } of apps) {
  const { status } = spawnSync(
    process.execPath,
    [resolve('node_modules/vite/bin/vite.js'), 'build'],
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
    }),
  );
}
// The home page lists these.
const installed = apps
  .filter(({ path }) => path)
  .map(({ path, name, names, about }) => ({ path, name, names, about }));
writeFileSync(join(output, 'apps.json'), JSON.stringify(installed));

if (demo) {
  // The server of the demo is the service worker of the site.
  const { status } = spawnSync(
    process.execPath,
    [
      resolve('node_modules/vite/bin/vite.js'),
      'build',
      '--outDir',
      output,
      '--emptyOutDir',
      'false',
    ],
    { cwd: 'apps/demo', stdio: 'inherit', env: { ...process.env, VITE_TUPA_DEMO: build } },
  );
  if (status !== 0) throw Error('Could not build the server of the demo.');
} else {
  // What the browser keeps, so the apps open without a connection.
  const all = readdirSync(output, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(output, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .toSorted();
  const lists = { apps: {}, large: {} };
  for (const path of paths) {
    const own = all.filter((file) =>
      path
        ? file.startsWith(`${path}/`)
        : !paths.some((other) => other && file.startsWith(`${other}/`)),
    );
    const files = own.filter((file) => file !== (path ? `${path}/index.html` : 'index.html'));
    const isLarge = (file) => statSync(join(output, file)).size > 1_200_000;
    lists.apps[path] = files.filter((file) => !isLarge(file)).map((file) => `/${file}`);
    lists.large[path] = files.filter(isLarge).map((file) => `/${file}`);
  }
  let worker = readFileSync('packages/account/src/offline/worker.js', 'utf8');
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
