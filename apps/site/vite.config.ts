import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin, runnerImport } from 'vite-plus';
import type { PageName } from './src/address';

const PAGES = ['docs', 'support', 'privacy', 'terms', 'i', '404'] satisfies PageName[];
const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** Writes the text of every page into its file, so that it can be read without JavaScript. */
const written = (): Plugin => {
  let mode = 'production';
  let write: ((page: PageName) => string) | undefined;
  return {
    name: 'written-pages',
    apply: 'build',
    configResolved(config) {
      ({ mode } = config);
    },
    async buildStart() {
      const { module } = await runnerImport<{ write: (page: PageName) => string }>(
        file('src/pages/write.tsx'),
        { mode, root: file('.'), configFile: false },
      );
      ({ write } = module);
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, { filename }) {
        const page = PAGES.find((name) => filename.endsWith(`/${name}.html`));
        if (!page) return html;
        return html.replace('<!--page-->', () => write!(page));
      },
    },
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        // This one is shown at any address, also inside folders that do not exist.
        const lost = bundle['404.html'];
        if (mode !== 'preview' && lost?.type === 'asset')
          lost.source = String(lost.source).replaceAll('"./', '"/');
        // What a person hands to their AI. The guide in the repository is the only copy.
        this.emitFile({
          type: 'asset',
          fileName: 'setup.md',
          source: readFileSync(file('../../docs/operate/agent-setup.md')),
        });
      },
    },
  };
};

/* Relative paths, so the same build runs at any address. */
export default defineConfig({
  base: './',
  plugins: [written()],
  /* Keeps light-dark(), which the controls use. A replacement for it would ignore setScheme(). */
  build: {
    target: 'es2022',
    cssTarget: 'esnext',
    assetsInlineLimit: 0,
    rolldownOptions: { input: ['index', ...PAGES].map((name) => file(`${name}.html`)) },
  },
  worker: { format: 'es' },
  resolve: {
    alias: [
      /* The small font file of this page takes the place of the full one. See scripts/font.py. */
      {
        find: '../../fonts/fonts.css',
        replacement: file('src/fonts.css'),
      },
    ],
  },
});
