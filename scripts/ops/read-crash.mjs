// Names the functions in a report from an iPhone. It needs a Mac with Xcode, and the file with the
// names (dSYM) of the same build. GitHub keeps that file with the run that released the app.
//
//   pbpaste | node scripts/ops/read-crash.mjs Trip.app.dSYM
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Where a program starts in its own file. MetricKit counts from there. */
const START = 0x100000000;

/** `nameOf` gets the address of a place in `binary` and gives the name. */
export function readCrash(report, { binary, builds }, nameOf) {
  const build = /^Build: ([\w-]+)$/m.exec(report)?.[1];
  if (build && !builds.includes(build.toUpperCase()))
    throw Error(`This file belongs to ${builds.join(', ')}, the report to ${build}.`);
  return report.replaceAll(/^(\s*)(\S+)\+0x([0-9a-f]+)$/gm, (line, space, name, place) =>
    name === binary ? `${space}${nameOf('0x' + (START + parseInt(place, 16)).toString(16))}` : line,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [dsym] = process.argv.slice(2);
  if (!dsym) throw Error('Usage: node scripts/ops/read-crash.mjs <name>.app.dSYM < report.txt');
  const folder = join(dsym, 'Contents/Resources/DWARF');
  const [binary] = readdirSync(folder);
  const file = join(folder, binary);
  const run = (tool, args) => execFileSync('xcrun', [tool, ...args], { encoding: 'utf8' }).trim();
  const builds = [...run('dwarfdump', ['--uuid', file]).matchAll(/UUID: ([\w-]+)/g)].map(
    ([, build]) => build,
  );
  console.log(
    readCrash(readFileSync(0, 'utf8'), { binary, builds }, (address) =>
      run('atos', ['-o', file, '-arch', 'arm64', '-l', '0x' + START.toString(16), address]),
    ),
  );
}
