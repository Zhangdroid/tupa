import { Fragment, type Node as Doc } from '@tiptap/pm/model';
import { parse, serialize } from './markdown';
import { schema } from './document';

/** What a record in a note is called for people who don't have it. Nothing for a photo that goes along. */
export type NameOf = (id: string, title: string) => string | undefined;

/** The note for people without Tupa: each record in it becomes words. */
function outside(doc: Doc, nameOf: NameOf): Doc {
  const { attrs, type } = doc;
  if (type.name === 'word' || type.name === 'card') {
    const name = nameOf(attrs.id, attrs.title) || attrs.title;
    if (type.name === 'word') return schema.text(name || '…', doc.marks);
    return schema.node('paragraph', null, name ? [schema.text(name)] : []);
  }
  return doc.isLeaf
    ? doc
    : doc.copy(Fragment.fromArray(doc.children.map((child) => outside(child, nameOf))));
}

/** For a file, and for apps that read Markdown. */
export const toMarkdown = (title: string, content: string, nameOf: NameOf) =>
  [title && `# ${title}`, serialize(outside(parse(content), nameOf))].filter(Boolean).join('\n\n');

/** For a message, where a sign of Markdown would only be in the way. */
export function toWords(title: string, content: string, nameOf: NameOf) {
  const words = (node: Doc): string =>
    node.isText
      ? node.text!
      : node.type.name === 'hardBreak'
        ? '\n'
        : node.children.map(words).join('');
  const lines = (node: Doc, indent: string): string[] => {
    const { name } = node.type;
    if (/List$/.test(name))
      return node.children.map((item, at) => {
        const { checked } = item.attrs;
        const sign =
          name === 'orderedList'
            ? `${Number(node.attrs.start ?? 1) + at}.`
            : checked === undefined
              ? '•'
              : checked
                ? '☑'
                : '☐';
        const [first = '', ...rest] = item.children.flatMap((child) =>
          lines(child, `${indent}   `),
        );
        return [`${indent}${sign} ${first.trimStart()}`, ...rest].join('\n');
      });
    if (name === 'table')
      return [node.children.map((row) => row.children.map(words).join('  |  ')).join('\n')];
    if (/^(blockquote|callout|fold)$/.test(name))
      return node.children.flatMap((child) => lines(child, indent));
    if (name === 'horizontalRule') return ['———'];
    return [indent + words(node).replace(/\n/g, `\n${indent}`)];
  };
  const parts = outside(parse(content), nameOf).children.map((node) => lines(node, '').join('\n'));
  return [title, ...parts]
    .map((part) => part.trimEnd())
    .filter(Boolean)
    .join('\n\n');
}

/** A name that every system takes for a file. */
export const fileName = (title: string) =>
  title
    .replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+/, '')
    .trim()
    .slice(0, 80)
    .trim();
