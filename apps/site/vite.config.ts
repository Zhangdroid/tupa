import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin, type Rolldown, runnerImport } from 'vite-plus';
import type { PageName } from './src/address';
import { apps } from './src/apps/plugin';
import { markdown } from './src/docs/markdown';
import type * as Write from './src/pages/write';

const PAGES = [
  'apps',
  'install',
  'docs',
  'support',
  'privacy',
  'terms',
  'i',
  '404',
] satisfies PageName[];
const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** One built page becomes the start page of the docs and a file for each of the others. */
const writeDocs = (
  bundle: Rolldown.OutputBundle,
  docs: ReturnType<typeof Write.writeDocs>,
  emit: (fileName: string, source: string) => void,
) => {
  const shell = bundle['docs.html'];
  if (shell?.type !== 'asset') throw Error('The page docs is not built.');
  const built = String(shell.source);
  const text = (words: string) => words.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  for (const { name, tab, about, html } of docs) {
    const start = name === 'index';
    const page = (start ? built : built.replaceAll('"./', '"../'))
      .replaceAll('Docs · Tupa', text(tab))
      .replace(
        /(<meta\s+(?:name="|property="og:)description"\s+content=")[^"]*/g,
        (_, before) => before + text(about),
      )
      .replaceAll('https://tupa.one/docs"', `https://tupa.one/docs${start ? '' : `/${name}`}"`)
      .replace('<!--page-->', () =>
        start ? html : html.replaceAll('="./assets/', '="../assets/'),
      );
    if (start) shell.source = page;
    else emit(`docs/${name}.html`, page);
  }
};

/** Writes the text of every page into its file, so that it can be read without JavaScript. */
const written = (): Plugin => {
  let mode = 'production';
  type Writer = typeof Write;
  let writer: Writer;
  return {
    name: 'written-pages',
    apply: 'build',
    configResolved(config) {
      ({ mode } = config);
    },
    async buildStart() {
      const { module } = await runnerImport<Writer>(file('src/pages/write.tsx'), {
        mode,
        root: file('.'),
        configFile: false,
        plugins: [markdown(), apps()],
      });
      writer = module;
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, { filename }) {
        const page = (['index', ...PAGES] as const).find((name) =>
          filename.endsWith(`/${name}.html`),
        );
        // The docs are written below, each page into a file of its own.
        if (!page || page === 'docs') return html;
        return html.replace('<!--page-->', () => writer.write(page));
      },
    },
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        // Written before the pictures got their names in the build.
        const names = new Map<string, string>(
          Object.values(bundle).flatMap((built) =>
            built.type === 'asset'
              ? built.originalFileNames.map((from) => [`/${from}`, `./${built.fileName}`] as const)
              : [],
          ),
        );
        const named = (html: string) =>
          html.replace(/(?<=(?:src|srcSet|href)=")\/src\/[^"]+/g, (from) => {
            const name = names.get(from);
            if (!name) throw Error(`${from} is not in the build.`);
            return name;
          });
        for (const page of ['index', ...PAGES]) {
          const built = bundle[`${page}.html`];
          if (built?.type === 'asset') built.source = named(String(built.source));
        }
        // This one is shown at any address, also inside folders that do not exist.
        const lost = bundle['404.html'];
        if (mode !== 'preview' && lost?.type === 'asset')
          lost.source = String(lost.source).replaceAll('"./', '"/');
        const docs = writer.writeDocs(named);
        writeDocs(bundle, docs, (fileName, source) =>
          this.emitFile({ type: 'asset', fileName, source }),
        );
        // For search engines. A link that was made for one person, and a lost one, are not in it.
        const pages = ['', ...PAGES.filter((page) => !['docs', 'i', '404'].includes(page))];
        const guides = docs.map(({ name }) => (name === 'index' ? 'docs' : `docs/${name}`));
        const places = [...pages, ...guides]
          .map((page) => `<url><loc>https://tupa.one/${page}</loc></url>`)
          .join('\n');
        this.emitFile({
          type: 'asset',
          fileName: 'sitemap.xml',
          source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${places}\n</urlset>\n`,
        });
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

/** Every page of the docs is one file while developing. */
const docsInDev = (): Plugin => ({
  name: 'docs-in-dev',
  configureServer(server) {
    server.middlewares.use((request, _, next) => {
      if (/^\/docs(\/[a-z-]+)?($|[?#])/.test(request.url ?? '')) request.url = '/docs.html';
      next();
    });
  },
});

/* Relative paths, so the same build runs at any address. */
export default defineConfig({
  base: './',
  plugins: [markdown(), apps(), written(), docsInDev()],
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
