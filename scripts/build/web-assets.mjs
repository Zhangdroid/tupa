import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { version } from './version.mjs';

/** What `respond` in server/web/apps.ts says about every file, for those that go out without it. */
const headers = [
  '/*',
  '  X-Content-Type-Options: nosniff',
  '  Referrer-Policy: no-referrer',
  "  Content-Security-Policy: frame-ancestors 'none'",
  ...['/assets/*', '/:app/assets/*'].flatMap((files) => [
    files,
    '  Cache-Control: public, max-age=31536000, immutable',
  ]),
  // The offline worker keeps the pages by these names. `respond` says why nobody may change them.
  ...['/index.html', '/:app/index.html'].flatMap((page) => [
    page,
    '  Cache-Control: no-cache, no-transform',
  ]),
  '',
].join('\n');

/** Adds the web apps built by build-web.mjs, and the version, to a Wrangler configuration in server/. */
export function addWebApps(config, root = '.', folder = 'dist/web') {
  config.define = { ...config.define, __TUPA_VERSION__: JSON.stringify(version()) };
  if (!existsSync(join(root, folder, 'index.html'))) return;
  writeFileSync(join(root, folder, '_headers'), headers);
  config.assets = {
    directory: `../${folder}`,
    binding: 'WEB',
    // Cloudflare hands out a file by its name, for free. Each question to a Worker counts, and all
    // sites of an account share what its plan allows in a day. The Worker answers what is no file:
    // the API, and an address inside an app.
    run_worker_first: false,
    // The offline worker keeps `/trip/index.html`. A redirect there could not open a page later.
    html_handling: 'none',
    not_found_handling: 'none',
  };
}
