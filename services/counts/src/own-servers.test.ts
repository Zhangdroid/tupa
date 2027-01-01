import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vite-plus/test';
import { webApps } from '../../../server/web/apps';

/*
 * A server of one's own, my.tupa.one too, never counts what people do on it. The code for that may only
 * be in the two sites, and the server keeps Cloudflare from adding its script.
 */
const root = fileURLToPath(new URL('../../..', import.meta.url));
const allowed = /^services\/(counts|site|demo)\//;
const about =
  /^(docs\/|pnpm-lock\.yaml$|scripts\/(deploy\/(counts|site)\.mjs|release\/targets(\.test)?\.mjs|verify\/)|.*\.md$)/;

test('no app and no server has the code that counts', () => {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], {
    cwd: root,
    encoding: 'utf8',
  })
    .trim()
    .split('\n')
    .filter((path) => /\.(tsx?|m?js|json|html|swift|kts?|yaml)$/.test(path));
  expect(files.length).toBeGreaterThan(500);
  const wrong = files.filter((path) => {
    if (allowed.test(path) || about.test(path)) return false;
    const text = readFileSync(`${root}/${path}`, 'utf8');
    return /@tupa\/counts|counts\.tupa\.one|startCounting|cloudflareinsights|sendBeacon/.test(text);
  });
  expect(wrong).toEqual([]);
});

test('Cloudflare may not add its script to the pages of a server', async () => {
  const pages = webApps(async (path) =>
    /^\/(trip\/)?index\.html$/.test(path) ? new Response('<html></html>') : undefined,
  );
  for (const path of ['/', '/trip/any-trip', '/settings'])
    expect(
      (await pages(new Request(`https://my.example${path}`)))?.headers.get('Cache-Control'),
      path,
    ).toContain('no-transform');
});
