import http from 'refractor/http';
import ini from 'refractor/ini';
import typescript from 'refractor/typescript';
import yaml from 'refractor/yaml';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { Marked, type Tokens } from 'marked';
import { highlight, LANGUAGES, refractor } from './highlight';
import type { Plugin } from 'vite-plus';
import { parseAllDocuments } from 'yaml';
import type { Platform } from './report';

// Only the guides use these, and their colors are ready before anyone opens them.
for (const language of [http, ini, typescript, yaml]) refractor.register(language);
refractor.alias('ini', ['dotenv']);
// Prism leaves names in objects plain in TypeScript, but not in JavaScript.
Object.assign(refractor.languages.typescript!, {
  'literal-property': Reflect.get(refractor.languages.javascript!, 'literal-property'),
});

/** What the site takes from the repository while it is built. */
export interface Repository {
  guides: GuideGroup[];
  features: AppFeatures[];
  flows: Record<string, FlowSource>;
}
export interface GuideGroup {
  title: string;
  guides: { slug: string; title: string; path: string }[];
}
export interface AppFeatures {
  app: string;
  /** Where the app exists. */
  platforms: Platform[];
  /** `flows` is empty when nothing plays the feature yet. */
  features: { name: string; flows: string[] }[];
}
export interface FlowSource {
  name: string;
  /** In the repository. */
  path: string;
  needsServer: boolean;
}
export interface Guide {
  title: string;
  html: string;
  path: string;
  parts: { id: string; title: string }[];
}

const SOURCE = 'https://github.com/Zhangdroid/tupa';
const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');

/** `docs/build/repository.md` is read at `/guides/build/repository`. */
export const slugOf = (path: string) =>
  path
    .replace(/^packages\/shared\/design\//, 'design/')
    .replace(/^docs\//, '')
    .replace(/\.md$/, '')
    .replace(/\/README$/, '');

/** The same names as on GitHub, so links to a part work on both. */
const idOf = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replaceAll(' ', '-');

const titleOf = (source: string) => /^# (.+)$/m.exec(source)?.[1] ?? '';

/** The list in docs/README.md decides which guides there are, and their order. */
export const readGroups = (
  index: string,
  titles: (path: string) => string | undefined,
): GuideGroup[] =>
  index
    .split(/^## /m)
    .slice(1)
    .map((part) => {
      const [head = '', ...lines] = part.split('\n');
      const paths = [...lines.join('\n').matchAll(/\]\(([^)#:]+\.md)\)/g)].map(([, to]) =>
        normalize(join('docs', to!)),
      );
      return {
        title: head.split(':')[0]!.trim(),
        guides: paths.flatMap((path) => {
          const title = titles(path);
          return title ? [{ slug: slugOf(path), title, path }] : [];
        }),
      };
    });

/** The folder of an app by its name: To-do lives in apps/todo. */
const folderOf = (app: string) => app.toLowerCase().replace(/[^a-z]/g, '');

/** Reads the tables of docs/testing/covered.md. */
export const readFeatures = (source: string): Omit<AppFeatures, 'platforms'>[] =>
  source
    .split(/^## /m)
    .slice(1)
    .flatMap((part) => {
      const [app = '', ...lines] = part.split('\n');
      const features = lines
        .filter((line) => line.startsWith('|'))
        // The names of the columns and the line below them.
        .slice(2)
        .map((line) => {
          const [, name = '', flow = ''] = line.split('|').map((cell) => cell.trim());
          const flows = flow.startsWith('none')
            ? []
            : flow.split(/,\s*/).map((one) => `${folderOf(app)}/${one}`);
          return { name, flows };
        });
      return features.length ? [{ app: app.trim(), features }] : [];
    });

/** Turns a guide into a page. Links between guides stay on the site, all others lead to the source. */
export const readGuide = (source: string, path: string, known: ReadonlySet<string>): Guide => {
  const parts: Guide['parts'] = [];
  const leadTo = (href: string) => {
    if (/^(https?:|mailto:|#)/.test(href)) return href;
    const [to = '', part] = href.split('#');
    const file = normalize(join(dirname(path), to)).replace(/\/$/, '');
    const hash = part ? `#${part}` : '';
    const readme = `${file}/README.md`;
    if (known.has(file)) return `/guides/${slugOf(file)}${hash}`;
    if (known.has(readme)) return `/guides/${slugOf(readme)}${hash}`;
    return `${SOURCE}/blob/main/${file}${hash}`;
  };
  const marked = new Marked({
    renderer: {
      heading({ tokens, depth, text }: Tokens.Heading) {
        const words = this.parser.parseInline(tokens);
        if (depth === 1) return '';
        const id = idOf(text);
        if (depth === 2) parts.push({ id, title: text.replaceAll(/[`*]/g, '') });
        // Pressing a title puts its address into the bar, to be passed on. A link inside it stays one.
        const title = words.includes('<a ') ? words : `<a href="#${id}">${words}</a>`;
        return `<h${depth} id="${id}">${title}</h${depth}>`;
      },
      link({ href, tokens }: Tokens.Link) {
        return `<a href="${escape(leadTo(href))}">${this.parser.parseInline(tokens)}</a>`;
      },
      image({ href, text }: Tokens.Image) {
        const file = normalize(join(dirname(path), href));
        return `<img src="${file === 'docs/architecture.svg' ? '/architecture.svg' : `${SOURCE}/raw/main/${file}`}" alt="${escape(text)}">`;
      },
      // The button gets its word in the language of the reader.
      code({ text, lang = '' }: Tokens.Code) {
        const pieces = highlight(text, lang)
          .map(({ text, is }) =>
            is ? `<span data-is="${is}">${escape(text)}</span>` : escape(text),
          )
          .join('');
        return `<figure class="code"><figcaption><span>${LANGUAGES[lang] ?? ''}</span><button type="button" data-copy></button></figcaption><pre tabindex="0"><code>${pieces}</code></pre></figure>`;
      },
      // Wide ones scroll by themselves on a phone.
      table(token: Tokens.Table) {
        const row = (cells: Tokens.TableCell[], tag: string) =>
          `<tr>${cells.map(({ tokens }) => `<${tag}>${this.parser.parseInline(tokens)}</${tag}>`).join('')}</tr>`;
        return `<div class="scrolls"><table><thead>${row(token.header, 'th')}</thead><tbody>${token.rows.map((cells) => row(cells, 'td')).join('')}</tbody></table></div>`;
      },
    },
  });
  const html = marked.parse(source, { async: false });
  return { title: titleOf(source), html, path, parts };
};

export const guidesOf = (root: string) => {
  const read = (path: string) => readFileSync(join(root, path), 'utf8');
  return readGroups(read('docs/README.md'), (path) =>
    existsSync(join(root, path)) ? titleOf(read(path)) : undefined,
  );
};

export const repository = (root: string): Plugin => {
  const read = (path: string) => readFileSync(join(root, path), 'utf8');
  const groups = guidesOf(root);
  const known = new Set(
    [...read('docs/README.md').matchAll(/\]\(([^)#:]+\.md)\)/g)].map(([, to]) =>
      normalize(join('docs', to!)),
    ),
  );
  const paths = new Map([...known].map((path) => [slugOf(path), path]));
  const flows = Object.fromEntries(
    globSync('apps/*/flows/*.yaml', { cwd: root })
      .toSorted()
      .map((path) => {
        const [, app, , file] = path.split('/');
        const head = parseAllDocuments(read(path))[0]!.toJS() as { name: string; tags?: string[] };
        return [
          `${app}/${file!.replace('.yaml', '')}`,
          {
            name: head.name,
            path,
            needsServer: head.tags?.includes('server') ?? false,
          },
        ];
      }),
  );
  return {
    name: 'tupa-repository',
    resolveId: (id) => (/^virtual:(repository|guides?)/.test(id) ? `\0${id}` : undefined),
    load(id) {
      if (id === '\0virtual:repository') {
        const all: Repository = {
          guides: groups,
          features: readFeatures(read('docs/testing/covered.md')).map((one) => {
            const has = (folder: string) =>
              existsSync(join(root, 'apps', folderOf(one.app), folder));
            return {
              ...one,
              platforms: [
                'Web',
                ...(has('ios') ? ['iOS'] : []),
                ...(has('android') ? ['Android'] : []),
              ] as Platform[],
            };
          }),
          flows,
        };
        return `export default ${JSON.stringify(all)}`;
      }
      // Each guide is a file of its own, fetched when someone opens it.
      if (id === '\0virtual:guides')
        return `export default {${[...paths.keys()]
          .map((slug) => `${JSON.stringify(slug)}: () => import('virtual:guide/${slug}')`)
          .join(',')}}`;
      const slug = /^\0virtual:guide\/(.+)$/.exec(id)?.[1];
      const path = slug && paths.get(slug);
      return path
        ? `export default ${JSON.stringify(readGuide(read(path), path, known))}`
        : undefined;
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'architecture.svg',
        source: read('docs/architecture.svg'),
      });
    },
    configureServer(server) {
      server.middlewares.use('/architecture.svg', (_, response) => {
        response.setHeader('Content-Type', 'image/svg+xml');
        response.end(read('docs/architecture.svg'));
      });
    },
  };
};
