// Builds the website with Astro: static pages, one stylesheet made from
// @tupa/tokens, the Liquid Glass components (React, styled with Tailwind; see
// src/islands) and small scripts as files (the Content-Security-Policy in
// src/headers.ts refuses inline scripts). Deployment values come from TUPA_*
// variables (see docs/self-hosting.md), read once in src/values.ts. The
// Worker in src/worker.ts serves the result from dist/.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import type { AstroIntegration } from 'astro';

import { pageValues, placeholders, readSiteConfig } from './src/site';
import { tokensCss } from './src/tokens-css';
import { appleAppSiteAssociationFile, assetLinksFile } from './src/well-known';

const FONT = fileURLToPath(
  import.meta.resolve('@fontsource-variable/gabarito/files/gabarito-latin-wght-normal.woff2'),
);
const FONT_LICENSE = fileURLToPath(import.meta.resolve('@fontsource-variable/gabarito/LICENSE'));

/** Files the site serves that are not pages, by path. */
function extraFiles(): Record<string, string> {
  const config = readSiteConfig(process.env);
  const files: Record<string, string> = {
    '.well-known/assetlinks.json': assetLinksFile(config),
    'fonts/Gabarito-OFL.txt': readFileSync(FONT_LICENSE, 'utf8'),
  };
  const aasa = appleAppSiteAssociationFile(config);
  if (aasa !== undefined) files['.well-known/apple-app-site-association'] = aasa;
  return files;
}

function site(): AstroIntegration {
  return {
    name: 'tupa-site',
    hooks: {
      'astro:config:setup': ({ logger, updateConfig }) => {
        const missing = placeholders(pageValues(readSiteConfig(process.env)));
        if (missing.length > 0) {
          logger.warn(`Fill in ${missing.join(', ')} in apps/web/src/site.ts before publishing.`);
        }
        updateConfig({
          vite: {
            plugins: [
              {
                name: 'tupa-tokens',
                enforce: 'pre',
                transform(code: string, id: string) {
                  if (!id.endsWith('/src/styles/site.css')) return undefined;
                  // Relative to the stylesheet, so Vite hashes the font and serves it itself.
                  const fontUrl = relative(dirname(id), FONT);
                  return code.replace('/* @tokens */', tokensCss(fontUrl));
                },
              },
            ],
          },
        });
      },
      'astro:server:setup': ({ server }) => {
        const files = extraFiles();
        server.middlewares.use((req, res, next) => {
          const body = files[(req.url ?? '').split('?')[0]?.slice(1) ?? ''];
          if (body === undefined) return next();
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end(body);
        });
      },
      'astro:build:done': ({ dir }) => {
        const root = fileURLToPath(dir);
        for (const [path, body] of Object.entries(extraFiles())) {
          const file = join(root, path);
          mkdirSync(dirname(file), { recursive: true });
          writeFileSync(file, body);
        }
      },
    },
  };
}

export default defineConfig({
  site: readSiteConfig(process.env).linkOrigin,
  output: 'static',
  // Keep the whitespace around {expressions} in running text.
  compressHTML: false,
  // /privacy is privacy.html; the Worker's assets serve it without the
  // extension (html_handling in wrangler.jsonc).
  trailingSlash: 'never',
  build: {
    format: 'file',
    // Hashed files go under /assets, which src/headers.ts caches for a year.
    assets: 'assets',
    // No inline <style>: the Content-Security-Policy allows only files.
    inlineStylesheets: 'never',
  },
  devToolbar: { enabled: false },
  integrations: [react(), site()],
  vite: {
    plugins: [tailwindcss()],
    build: {
      // No inline scripts or data: URLs, which the Content-Security-Policy refuses.
      assetsInlineLimit: 0,
    },
  },
});
