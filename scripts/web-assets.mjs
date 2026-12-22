import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** Adds the web apps built by build-web.mjs to a Wrangler configuration in server/. */
export function addWebApps(config, root = '.', folder = 'dist/web') {
  if (!existsSync(join(root, folder, 'index.html'))) return;
  config.assets = {
    directory: `../${folder}`,
    binding: 'WEB',
    // The Worker decides which file answers.
    run_worker_first: true,
    html_handling: 'none',
    not_found_handling: 'none',
  };
}
