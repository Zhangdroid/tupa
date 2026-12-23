// Makes a new app from the template: pnpm new-app reading --name Reading --zh 阅读
// It writes apps/reading, a small app that already signs in, syncs, works offline and has settings,
// samples, two languages and tests. The template beside this file is that app, under the name Sample.
import { cpSync, existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const template = fileURLToPath(new URL('template', import.meta.url));
const made = new Set([
  ...['node_modules', 'dist', '.tanstack', '.build', '.swiftpm', 'xcuserdata'],
  ...['build', '.gradle', '.kotlin', 'local.properties'],
]);
// Here the name is part of the code, which takes no spaces and only plain letters.
const code = /\.(swift|pbxproj|plist|entitlements|kts?|xml)$/;
const android = /\.(kts?|xml)$/;
// Paths that the home page and the server use themselves.
const taken = new Set(['connect', 'settings', 'setup', 'v1', 'mcp', 'assets', 'sample']);

/** Writes the app and returns its folder. */
export function createApp({ path, name, zh = name, apps }) {
  if (!/^[a-z][a-z0-9-]*$/.test(path ?? ''))
    throw Error('Name the app with lowercase letters, digits and hyphens, such as reading.');
  if (taken.has(path)) throw Error(`Tupa itself uses /${path}. Choose another name.`);
  if (/[^\p{L}\p{N} -]/u.test(name + zh))
    throw Error('Use only letters, digits, spaces and hyphens in the names.');
  const folder = join(apps, path);
  if (existsSync(folder)) throw Error(`${folder} exists already.`);
  cpSync(template, folder, {
    recursive: true,
    filter: (source) => !made.has(basename(source)),
  });
  // Swift calls apps/daily-notes DailyNotes.
  const word = path
    .replaceAll(/(?:^|-)(.)/g, (_, letter) => letter.toUpperCase())
    .replaceAll('-', '');
  // Kotlin and Android call it dailynotes.
  const plain = path.replaceAll('-', '');
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || /\.(png|jar)$/.test(entry.name)) continue;
    const file = join(entry.parentPath, entry.name);
    let text = readFileSync(file, 'utf8');
    if (android.test(entry.name))
      text = text
        .replaceAll('one.tupa.sample', `one.tupa.${plain}`)
        .replaceAll('"Sample"', `"${name}"`)
        // Folders of resources, and the module without Android code.
        .replaceAll(/(?<=[":])sample(?=\/|-core)/g, path)
        .replaceAll('into("sample")', `into("${path}")`);
    // Only this one holds the name that people read.
    const own =
      code.test(entry.name) && entry.name !== 'strings.xml'
        ? text
            .replaceAll(/(?<=\.)sample(?=[".])/g, path)
            .replaceAll(/\bSample(?=(App|Core|CoreTests)?\b)/g, word)
            // The template lies one folder deeper than an app.
            .replaceAll('../../../../', '../../../')
        : text
            .replaceAll(/(?<=['"/.])sample(?=['"/.])/g, path)
            .replaceAll(/\bSample\b/g, name)
            .replace('../../../tsconfig.base.json', '../../tsconfig.base.json');
    writeFileSync(file, own.replaceAll('示例', zh));
  }
  // The deepest first, so that the folders above keep their path.
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true }).reverse())
    if (entry.isDirectory() && entry.name === 'sample')
      renameSync(join(entry.parentPath, 'sample'), join(entry.parentPath, plain));
    else if (/^Sample(App)?($|\.)/.test(entry.name))
      renameSync(
        join(entry.parentPath, entry.name),
        join(entry.parentPath, entry.name.replace('Sample', word)),
      );
  const file = join(folder, 'package.json');
  const { tupa, ...rest } = JSON.parse(readFileSync(file, 'utf8'));
  const { about, ...first } = tupa;
  const names = zh === name ? {} : { names: { 'zh-Hans': zh } };
  writeFileSync(
    file,
    JSON.stringify({ ...rest, tupa: { ...first, ...names, about } }, null, 2) + '\n',
  );
  return folder;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { name: { type: 'string' }, zh: { type: 'string' } },
  });
  const [path = ''] = positionals;
  const name = values.name ?? path.replace(/^./, (letter) => letter.toUpperCase());
  const apps = fileURLToPath(new URL('../../apps', import.meta.url));
  try {
    createApp({ path, name, zh: values.zh ?? name, apps });
    console.log(`Made apps/${path}. Next:

  pnpm install
  pnpm --filter @tupa/${path} dev

Then follow docs/build/new-app.md from step 1. Still to replace, because only you know them:
the icon in public/icon.svg, the texts in shared/messages, the samples in shared/, the sentence
about the app in package.json, and the records in src/core/model.ts, shared/Core/Model.swift and
Model.kt. The iPhone app is in ios/, for Xcode. The one for Android is in android/.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
