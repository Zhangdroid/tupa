// Puts the home page from apps/site into a build of the earlier website, which still holds the other
// pages of tupa.one: node scripts/ops/site.mjs <folder of apps/web on the archive branch>
// Build both first. It deploys nothing. See apps/site/README.md for the steps around it.
import { cpSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [target] = process.argv.slice(2);
if (!target) throw Error('Name the folder of the earlier website.');
const site = resolve('apps/site/dist');
const old = resolve(target, 'dist');
for (const folder of [site, old])
  if (!existsSync(join(folder, 'index.html'))) throw Error(`${folder} is not built.`);

const kept = ['privacy', 'terms', 'support', 'docs', 'i', '404'];
for (const page of kept)
  if (!existsSync(join(old, `${page}.html`)) && !existsSync(join(old, page, 'index.html')))
    throw Error(`The page ${page} is missing from ${old}.`);
const links = join(old, '.well-known/apple-app-site-association');
if (!existsSync(links)) throw Error('Set TUPA_APPLE_TEAM_ID and build again, or app links stop.');

// A file with the same name and other content would change a page that has to stay.
for (const name of readdirSync(site, { recursive: true, withFileTypes: true })) {
  if (!name.isFile() || name.name === 'index.html') continue;
  const from = join(name.parentPath, name.name);
  const to = join(old, from.slice(site.length));
  if (existsSync(to) && !readFileSync(from).equals(readFileSync(to)))
    throw Error(`${to} already exists.`);
}
cpSync(site, old, { recursive: true });
cpSync(resolve('apps/site/worker.mjs'), resolve(target, 'src/site-worker.mjs'));
console.log(`Ready in ${target}. Its Worker is src/site-worker.mjs.`);
