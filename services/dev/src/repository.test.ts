import { existsSync, globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vite-plus/test';
import { CHECKS } from './content';
import { readFeatures, readGroups, readGuide, slugOf } from './repository';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const read = (path: string) => readFileSync(root + path, 'utf8');

test('every flow in the list exists, and every flow is in the list', () => {
  const listed = readFeatures(read('docs/testing/covered.md')).flatMap(({ features }) =>
    features.flatMap(({ flows }) => flows),
  );
  for (const flow of listed) {
    const [app, name] = flow.split('/');
    expect(existsSync(`${root}apps/${app}/flows/${name}.yaml`), flow).toBe(true);
  }
  const flows = globSync('apps/*/flows/*.yaml', { cwd: root }).map((path) =>
    path
      .replace(/^apps\//, '')
      .replace('/flows/', '/')
      .replace('.yaml', ''),
  );
  expect([...new Set(listed)].toSorted()).toEqual(flows.toSorted());
});

test('every guide of the index is found', () => {
  const groups = readGroups(read('docs/README.md'), (path) =>
    existsSync(root + path) ? path : undefined,
  );
  const slugs = groups.flatMap(({ guides }) => guides.map(({ slug }) => slug));
  expect(slugs.length).toBeGreaterThan(50);
  expect(slugs).toContain('build/repository');
  expect(groups.map(({ title }) => title)).toContain('Records, files and imports');
});

test('links stay on the site where they can', () => {
  const known = new Set(['docs/data/jobs.md', 'conformance/README.md']);
  const { html, parts, title } = readGuide(
    '# One\n\n## `A` part\n\n[a](../data/jobs.md#b) [c](../../server/api) [d](../../conformance/README.md) [e](https://example.com)\n',
    'docs/build/one.md',
    known,
  );
  expect(title).toBe('One');
  expect(parts).toEqual([{ id: 'a-part', title: 'A part' }]);
  expect(html).toContain('href="/guides/data/jobs#b"');
  expect(html).toContain('href="https://github.com/Zhangdroid/tupa/blob/main/server/api"');
  expect(html).toContain('href="/guides/conformance"');
  expect(html).toContain('href="https://example.com"');
  expect(slugOf('packages/shared/design/language.md')).toBe('design/language');
});

test('the site explains every check that runs', () => {
  const names = [...read('scripts/verify/changes.mjs').matchAll(/name: '([^']+)'/g)].map(
    ([, name]) => name,
  );
  expect(names.length).toBeGreaterThan(15);
  expect(names.filter((name) => !CHECKS[name!])).toEqual([]);
});
