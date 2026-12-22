// Puts the pages from apps/site into a build of the earlier website, whose Worker still answers the
// first Trip app and whose files let links open it: node scripts/ops/site.mjs <folder of apps/web on the archive branch>
// Build both first. It deploys nothing. See apps/site/README.md for the steps around it.
import { cpSync, existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [target] = process.argv.slice(2);
if (!target) throw Error('Name the folder of the earlier website.');
const site = resolve('apps/site/dist');
const old = resolve(target, 'dist');
for (const folder of [site, old])
  if (!existsSync(join(folder, 'index.html'))) throw Error(`${folder} is not built.`);

const pages = ['index', 'docs', 'support', 'privacy', 'terms', 'i', '404'];
for (const page of pages)
  if (!existsSync(join(site, `${page}.html`))) throw Error(`The page ${page} is not built.`);
if (readFileSync(join(site, '404.html'), 'utf8').includes('"./'))
  throw Error('This is the build for a preview. Build again without a mode.');
const links = join(old, '.well-known/apple-app-site-association');
if (!existsSync(links)) throw Error('Set TUPA_APPLE_TEAM_ID and build again, or app links stop.');

// Only the pages may change. Another file with the same name would break something that has to stay.
for (const name of readdirSync(site, { recursive: true, withFileTypes: true })) {
  if (!name.isFile() || pages.includes(name.name.replace(/\.html$/, ''))) continue;
  const from = join(name.parentPath, name.name);
  const to = join(old, from.slice(site.length));
  if (existsSync(to) && !readFileSync(from).equals(readFileSync(to)))
    throw Error(`${to} already exists.`);
}
// The docs have a folder of pages next to their start page.
for (const page of pages) rmSync(join(old, page), { recursive: true, force: true });
cpSync(site, old, { recursive: true });
cpSync(resolve('apps/site/worker.mjs'), resolve(target, 'src/site-worker.mjs'));
console.log(`Ready in ${target}. Its Worker is src/site-worker.mjs.`);
