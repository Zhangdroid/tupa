import { marked, type Token, type Tokens } from 'marked';
import type { Plugin } from 'vite-plus';

/** One page of the docs, as written in `en` or `zh`. */
export interface Doc {
  name: string;
  /** For the list of pages, where the name is too long. */
  short?: string;
  title: string[];
  lead: string;
  about: string;
  parts: DocPart[];
}
export interface DocPart {
  /** Other sites link to these, so keep them. */
  id: string;
  title: string;
  /** Commands stand apart, because each has a button that copies it. */
  body: ({ html: string } | { code: string })[];
}

const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
/** A cell with more than a word or two gets a line of its own on a phone. */
const LONG = 24;
/** Chinese characters are twice as wide as Latin ones. */
const widthOf = (text: string) => text.length + (text.match(/[\u3000-\uffff]/g)?.length ?? 0);

const table = ({ header, rows }: Tokens.Table) => {
  const inline = (cell: Tokens.TableCell) =>
    marked.parser([{ type: 'text', raw: '', text: '', tokens: cell.tokens }]);
  const stacks = rows.some((row) => row.some(({ text }) => widthOf(text) > LONG));
  const head = header.map((cell) => `<th scope="col">${inline(cell)}</th>`).join('');
  const body = rows
    .map((row) => {
      const cells = row.map((cell, i) =>
        i
          ? `<td data-label="${escape(header[i]!.text)}">${inline(cell)}</td>`
          : `<th scope="row">${inline(cell)}</th>`,
      );
      return `<tr>${cells.join('')}</tr>`;
    })
    .join('');
  return `<table${stacks ? ' data-stacks' : ''}><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
};

/** Reads a page: a few lines between `---`, then one part for each `## Title {#id}`. */
export const read = (source: string, file: string): Doc => {
  const [, head, text] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(source) ?? [];
  if (!head || !text) throw Error(`${file} has no lines between --- at its start.`);
  const said = Object.fromEntries(
    head.split('\n').map((line) => {
      const at = line.indexOf(':');
      return [line.slice(0, at), line.slice(at + 1).trim()];
    }),
  );
  for (const key of ['name', 'title', 'lead', 'about'])
    if (!said[key]) throw Error(`${file} has no ${key}.`);
  const parts: DocPart[] = [];
  for (const token of marked.lexer(text) as Token[]) {
    if (token.type === 'space') continue;
    if (token.type === 'heading' && token['depth'] === 2) {
      const [, title, id] = /^(.*?) \{#([a-z-]+)\}$/.exec(token['text'] as string) ?? [];
      if (!title || !id) throw Error(`${file}: "${token['text']}" needs an ID, such as {#start}.`);
      parts.push({ id, title, body: [] });
      continue;
    }
    const body = parts.at(-1)?.body;
    if (!body) throw Error(`${file} has text before its first heading.`);
    if (token.type === 'code') {
      body.push({ code: token['text'] as string });
      continue;
    }
    const html = token.type === 'table' ? table(token as Tokens.Table) : marked.parser([token]);
    const last = body.at(-1);
    if (last && 'html' in last) last.html += html;
    else body.push({ html });
  }
  return {
    name: said['name']!,
    ...(said['short'] && { short: said['short'] }),
    title: said['title']!.split(' | '),
    lead: said['lead']!,
    about: said['about']!,
    parts,
  };
};

/** Turns the Markdown files of the docs into data while the site is built. */
export const markdown = (): Plugin => ({
  name: 'docs-markdown',
  transform: {
    filter: { id: /\/docs\/(en|zh)\/[a-z-]+\.md$/ },
    handler: (source, id) => ({
      code: `export default ${JSON.stringify(read(source, id))}`,
      moduleType: 'js',
    }),
  },
});
