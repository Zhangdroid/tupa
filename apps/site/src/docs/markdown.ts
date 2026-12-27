import { marked, type Token, type Tokens } from 'marked';
import type { ThingName } from '../sections/Model';
import type { Plugin } from 'vite-plus';

/** One page of the docs, as written in `en` or `zh`. */
export interface Doc {
  name: string;
  title: string[];
  lead: string;
  about: string;
  /** The model beside the title. Pages that start with a drawing have none. */
  thing?: ThingName;
  parts: DocPart[];
}
export interface DocPart {
  /** Other sites link to these, so keep them. */
  id: string;
  title: string;
  /** A picture that stands beside the words of this part. */
  beside?: Picture;
  body: DocPiece[];
}
/** `![what it shows](shot:trip-new)` */
export interface Picture {
  /** The name of a screen in `shots`, or of a drawing in `drawings.tsx`. */
  name: string;
  /** What someone who can't see it needs to know. */
  alt: string;
}
export type DocPiece =
  | { html: string }
  /** Commands stand apart, because each has a button that copies it. */
  | { code: string }
  | { shot: Picture }
  | { draw: Picture }
  /** A list whose every line starts with a picture. With numbers it is a way to go. */
  | { steps: (Picture & { html: string })[]; ordered: boolean };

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

const pictureOf = (token: Token | undefined): (Picture & { kind: string }) | undefined => {
  if (token?.type !== 'image') return;
  const { href, text } = token as Tokens.Image;
  const [, kind = '', name = ''] = /^(shot|draw|beside):([a-z-]+)$/.exec(href) ?? [];
  if (!name) throw Error(`A picture needs a name, such as shot:trip-new, and not ${href}.`);
  if (!text) throw Error(`${href} needs words for people who can't see it.`);
  return { kind, name, alt: text };
};
/** A list of steps with a picture each. Undefined for any other list. */
const stepsOf = ({ items, ordered }: Tokens.List): DocPiece | undefined => {
  const steps = items.flatMap(({ tokens: [first] }) => {
    const [image, ...rest] = (first as Tokens.Text | undefined)?.tokens ?? [];
    const picture = pictureOf(image);
    if (!picture) return [];
    const { name, alt } = picture;
    const words = marked.parser([{ type: 'text', raw: '', text: '', tokens: rest }]);
    return { name, alt, html: `<p>${words.trim()}</p>` };
  });
  return steps.length && steps.length === items.length ? { steps, ordered } : undefined;
};

/** A phone may break a command between its words, but not after the hyphen of a word that fits on a line. */
marked.use({
  renderer: {
    codespan: ({ text }) =>
      `<code>${escape(text).replace(/\S+/g, (word) =>
        word.includes('-') && word.length <= 24 ? `<span>${word}</span>` : word,
      )}</code>`,
  },
});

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
    const part = parts.at(-1);
    if (!part) throw Error(`${file} has text before its first heading.`);
    const { body } = part;
    if (token.type === 'code') {
      body.push({ code: token['text'] as string });
      continue;
    }
    const [only, ...others] = token.type === 'paragraph' ? (token.tokens ?? []) : [];
    const picture = others.length ? undefined : pictureOf(only);
    if (picture) {
      const { kind, ...of } = picture;
      if (kind === 'beside') part.beside = of;
      else body.push(kind === 'shot' ? { shot: of } : { draw: of });
      continue;
    }
    const steps = token.type === 'list' ? stepsOf(token as Tokens.List) : undefined;
    if (steps) {
      body.push(steps);
      continue;
    }
    const html = token.type === 'table' ? table(token as Tokens.Table) : marked.parser([token]);
    const last = body.at(-1);
    if (last && 'html' in last) last.html += html;
    else body.push({ html });
  }
  return {
    name: said['name']!,
    title: said['title']!.split(' | '),
    lead: said['lead']!,
    about: said['about']!,
    ...(said['thing'] && { thing: said['thing'] as ThingName }),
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
