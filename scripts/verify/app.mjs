// Says what a new app still has of the template, and which of its samples and flows are missing.
//
//   pnpm check:app            all product apps
//   pnpm check:app reading    one of them
//
// Every other check passes for an app that nobody has thought about yet. This one does not.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkApps } from './apps.mjs';

const repository = fileURLToPath(new URL('../..', import.meta.url));
const template = join(repository, 'scripts/new-app/template');
const parse = (file) => JSON.parse(readFileSync(file, 'utf8'));
/** Every text with the names that lead to it, such as `home.empty`. */
const textsOf = (value, path = '') =>
  typeof value === 'string'
    ? [[path, value]]
    : Object.entries(value).flatMap(([name, next]) =>
        textsOf(next, path ? `${path}.${name}` : name),
      );

/** Everything that is still to do in the folder of an app. */
export function unfinished(folder, covered) {
  const problems = [];
  const path = basename(folder);
  const same = (file) =>
    readFileSync(join(folder, file)).equals(readFileSync(join(template, file)));

  const plan = existsSync(join(folder, 'APP.md')) && readFileSync(join(folder, 'APP.md'), 'utf8');
  if (!plan) problems.push('APP.md is missing. Copy it from scripts/new-app/template.');
  else if (/TODO/.test(plan))
    problems.push(`APP.md has ${plan.match(/TODO/g).length - 1} answers to give.`);

  // The template starts with the Home brand icon.
  if (path !== 'home' && same('public/icon.svg'))
    problems.push('public/icon.svg is still the one of the template.');
  const { about } = parse(join(folder, 'package.json')).tupa;
  if (about.en === parse(join(template, 'package.json')).tupa.about.en)
    problems.push('package.json has no sentence about the app yet.');

  // Labels such as “Notes” may stay. Sentences are about the app, or they say nothing.
  // The second page of the introduction is true of every app.
  const own = new Map(textsOf(parse(join(folder, 'shared/messages/en.json'))));
  for (const [name, text] of textsOf(parse(join(template, 'shared/messages/en.json'))))
    if (own.get(name) === text && text.split(' ').length > 3 && name !== 'intro.two.body')
      problems.push(`shared/messages: ${name} is still “${text.replaceAll('\n', ' ')}”`);

  // Home renders the examples owned by the apps it lists.
  if (path !== 'home') {
    const samples = parse(join(folder, 'shared/samples.en.json'));
    const old = new Set(
      textsOf(parse(join(template, 'shared/samples.en.json'))).map(([, text]) => text),
    );
    if (textsOf(samples).some(([, text]) => old.has(text)))
      problems.push('shared/samples: some are still those of the template.');
    // Samples that all look alike hide what breaks with the first real entry.
    const texts = textsOf(samples).map(([, text]) => text);
    if (!texts.some((text) => text.length >= 32 && text.length < 120))
      problems.push('shared/samples: none has a long name, of 32 characters or more.');
    const lists = Array.isArray(samples)
      ? [samples]
      : Object.values(samples).filter((value) => Array.isArray(value) && value.length > 1);
    const isVaried = lists.some((list) => {
      const facts = new Set(list.flatMap((one) => Object.keys(one)));
      return list.some((one) => Object.keys(one).length < facts.size);
    });
    if (!isVaried) problems.push('shared/samples: every entry has every fact, so none is missing.');
  }
  if (parse(join(folder, 'store/release.json')).web === 'development')
    problems.push('Set web to ready in store/release.json before publishing to main.');
  const flows = readdirSync(join(folder, 'flows')).filter((file) => file.endsWith('.yaml'));
  for (const file of flows) {
    const name = file.replace('.yaml', '');
    if (!new RegExp(`\\|\\s*${name}\\s*\\|`).test(covered))
      problems.push(`flows/${file} is not in docs/testing/covered.md.`);
    if (existsSync(join(template, 'flows', file)))
      problems.push(`flows/${file} is still the one of the template.`);
  }
  if (!flows.length) problems.push(`No flow plays ${path}.`);
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const apps = join(repository, 'apps');
  const chosen = process.argv.slice(2);
  let all;
  try {
    all = checkApps({ apps }).map((product) => product.id);
    for (const id of chosen) if (!all.includes(id)) throw Error('Unknown product app ' + id);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
  const covered = readFileSync(join(repository, 'docs/testing/covered.md'), 'utf8');
  let count = 0;
  for (const app of chosen.length ? chosen : all)
    for (const problem of unfinished(join(apps, app), covered)) {
      count++;
      console.log(`✗ ${app}: ${problem}`);
    }
  console.log(count ? `${count} things to do.` : 'Nothing is left of the template.');
  process.exitCode = count ? 1 : 0;
}
