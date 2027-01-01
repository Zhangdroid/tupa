import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vite-plus/test';

/*
 * The parts of language.md that a machine can check, for every app and shared screen. An exception
 * needs a reason: write a comment that starts with "design:" on the line or the line above it. In the
 * first line of a file it covers the whole file, for example for the colors of a drawn object.
 */
const root = fileURLToPath(new URL('../../..', import.meta.url));
const read = (pattern: string) =>
  globSync(pattern, {
    cwd: root,
    exclude: (path) => /node_modules|dist|generated/.test(String(path)),
  }).map((file) => ({ file, lines: readFileSync(`${root}/${file}`, 'utf8').split('\n') }));

const find = (files: ReturnType<typeof read>, wrong: RegExp) =>
  files.flatMap(({ file, lines }) =>
    /design:/.test(lines[0]!)
      ? []
      : lines.flatMap((line, i) =>
          wrong.test(line) && !/design:/.test(line + (lines[i - 1] ?? ''))
            ? [`${file}:${i + 1} ${line.trim()}`]
            : [],
        ),
  );

const screensFor = (extension: 'css' | 'tsx') =>
  ['apps/*/web', 'services/*/src', 'packages/web/{core,ui,map}', 'packages/{web,shared}/*/src']
    .flatMap((folder) => read(`${folder}/**/*.${extension}`))
    .filter(
      ({ file }) =>
        !/^packages[\\/](web[\\/]controls(-preview)?|shared[\\/]scenes)[\\/]/.test(file),
    );

const styles = screensFor('css');

test('colors come from the tokens', () => {
  // #0000 and #000 also serve as the two ends of a mask.
  const color = /#(?!0{3,4}\b)[\da-f]{3,8}\b|\b(rgb|hsl|oklch)a?\(/i;
  expect(find(styles, color), 'Use a --t- color, see packages/shared/design/language.md').toEqual(
    [],
  );
});

test('pages have no repeated patterns', () => {
  expect(
    find(styles, /repeating-\w+-gradient/),
    'See Decoration in packages/shared/design/language.md',
  ).toEqual([]);
});

test('sheets and cards come from the shared controls, which grow smoothly', () => {
  const screens = screensFor('tsx');
  expect(
    find(screens, /<dialog\b|className="[^"]*\bt-(card|sheet)\b/),
    'Use Sheet or Card, see Motion in packages/shared/design/language.md',
  ).toEqual([]);
});

test('what scrolls stops at its edge without a bounce', () => {
  const all = [...styles, ...read('packages/web/{controls,controls-preview}/src/**/*.css')];
  const wrong = all.flatMap(({ file, lines }) =>
    [...lines.join('\n').matchAll(/([^{}]*)\{([^{}]*)\}/g)]
      .filter(([, , rule]) => /overflow(-[xy])?:[^;]*\b(auto|scroll)\b/.test(rule!))
      .filter(([, , rule]) => !/overscroll-behavior(-[xy])?: none/.test(rule!))
      .map(([, selector]) => `${file} ${selector!.trim()}`),
  );
  expect(
    wrong,
    'Add overscroll-behavior: none, see Motion in packages/shared/design/language.md',
  ).toEqual([]);
  // Nothing may bring the bounce back for the page or a sheet.
  expect(find(all, /overscroll-behavior[^;]*(auto|contain)/)).toEqual([]);
  const page = read('packages/web/controls/src/styles.css')[0]!.lines.join('\n');
  expect(page).toMatch(/\nhtml \{[^}]*overscroll-behavior-y: none/);
});

test('the words of a button stay on one line', () => {
  const swift = [...read('apps/*/ios/**/*.swift'), ...read('packages/apple/*/Sources/**/*.swift')];
  expect(
    find(swift, /buttonBorderShape\(\.capsule\)/).filter(
      (one) => !one.includes('/ButtonWords.swift:'),
    ),
    'Use glassCapsule(), which never breaks its words',
  ).toEqual([]);
  const wraps = styles.flatMap(({ file, lines }) =>
    [...lines.join('\n').matchAll(/([^{}]*\.t-button[^{}]*)\{([^{}]*)\}/g)]
      .filter(([, , rule]) => /white-space: (normal|pre-wrap)/.test(rule!))
      .map(([, selector]) => `${file} ${selector!.trim()}`),
  );
  expect(wraps, 'Shorten the words, see packages/shared/design/language.md').toEqual([]);
});

test('icons come from the Tupa set', () => {
  const library =
    /"(@phosphor-icons|lucide|@heroicons|@tabler\/icons|react-icons|@fortawesome|@radix-ui\/react-icons|@mui\/icons)/;
  expect(
    find(
      [
        ...read('apps/*/package.json'),
        ...read('services/*/package.json'),
        ...read('packages/web/package.json'),
        ...read('packages/*/*/package.json'),
      ],
      library,
    ),
    'Draw a missing icon in packages/shared/design/icons/draw.py',
  ).toEqual([]);
});

test('every app shows whose it is at the top left', () => {
  for (const [app, files] of [
    ...globSync('apps/*/ios', { cwd: root }).map((app) => [app, `${app}/**/*.swift`] as const),
    ...globSync('apps/{home,trip}', { cwd: root }).map(
      (app) => [app, `${app}/web/**/*.tsx`] as const,
    ),
  ])
    expect(
      read(files).some(({ lines }) => /<(Brand|HomePage)\b|\bBrand\(/.test(lines.join('\n'))),
      `${app} needs Brand on its first screen, see packages/shared/design/language.md`,
    ).toBe(true);
});
