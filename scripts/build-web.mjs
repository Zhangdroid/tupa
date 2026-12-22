// Builds every web app into dist/web, where the server looks for them. An app
// names its path in package.json: "tupa": { "path": "trip", "name": "Trip" }.
// Optional `names` and `about` hold the name and one sentence for each language.
// The one without a path answers at the root. `"tupa": false` marks a website that no server serves.
// With --demo it builds the public demo into dist/demo instead: the same apps on examples, without a
// server. See docs/operate/demo.md.
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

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
for (const { folder, path = '' } of apps) {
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
}
// The home page lists these.
const installed = apps
  .filter(({ path }) => path)
  .map(({ path, name, names, about }) => ({ path, name, names, about }));
writeFileSync(join(output, 'apps.json'), JSON.stringify(installed));
