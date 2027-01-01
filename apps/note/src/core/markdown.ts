import type { Node as Doc } from '@tiptap/pm/model';
import MarkdownIt, { type StateCore, type Token } from 'markdown-it';
import {
  defaultMarkdownSerializer,
  MarkdownParser,
  MarkdownSerializer,
  type MarkdownSerializerState,
} from 'prosemirror-markdown';
import { schema } from './document';
import { addressOf, refFrom, type Ref } from './refs';

const md = MarkdownIt('commonmark', { html: false, linkify: true }).enable([
  'strikethrough',
  'linkify',
  'table',
]);
// Pictures from elsewhere would tell their server who reads the note, so they stay links.
md.disable('image');
// "Meet at 8.30 in the park.Then" holds no address.
md.linkify.set({ fuzzyLink: false, fuzzyEmail: false });

/** `[Kyoto](tupa:…)` becomes one thing: a card when it is alone in its line, otherwise a word. */
function readRecords(state: StateCore) {
  const { tokens } = state;
  for (const { children } of tokens) {
    if (!children) continue;
    for (let at = 0; at < children.length; at++) {
      const open = children[at]!;
      const ref = open.type === 'link_open' && refFrom(open.attrGet('href') as string | null);
      if (!ref) continue;
      const end = children.findIndex((token, index) => index > at && token.type === 'link_close');
      const word = new state.Token('word', '', 0);
      const inside = children.slice(at + 1, end);
      word.meta = { ...ref, title: inside.map(({ content }) => content).join('') };
      children.splice(at, end - at + 1, word);
    }
  }
  /** How deep it is in lists and tables, where a record is always a word. */
  let inside = 0;
  for (let at = 0; at < tokens.length - 2; at++) {
    const [open, inline] = [tokens[at]!, tokens[at + 1]!];
    if (/^(bullet_list|ordered_list|task_list|table)_/.test(open.type)) inside += open.nesting;
    if (open.type !== 'paragraph_open' || inside) continue;
    const words = inline.children?.filter(({ type, content }) => type !== 'text' || content.trim());
    if (words?.length !== 1 || words[0]!.type !== 'word') continue;
    const card = new state.Token('card', '', 0);
    card.meta = words[0]!.meta;
    tokens.splice(at, 3, card);
  }
}

const box = /^\[([ xX])\](?:\s+|$)/;

/** Lines with a box become a list to tick off. Other points of the same list stay beside it. */
function readBoxes(state: StateCore) {
  const next: Token[] = [];
  /** The list that is open at each depth: whether it has boxes, or not decided yet. */
  const lists: { open: Token; boxes?: boolean }[] = [];
  const { tokens } = state;
  tokens.forEach((token, at) => {
    const list = lists.at(-1);
    if (token.type === 'bullet_list_open') {
      lists.push({ open: token });
      return;
    }
    if (token.type === 'ordered_list_open') lists.push({ open: token, boxes: false });
    if (token.type === 'bullet_list_close') {
      lists.pop();
      // An empty list never opened.
      if (list?.boxes === undefined) return;
      if (list.boxes) token.type = 'task_list_close';
      next.push(token);
      return;
    }
    if (token.type === 'ordered_list_close') lists.pop();
    if (token.type === 'list_item_open' && list?.open.type === 'bullet_list_open') {
      const text = tokens[at + 2];
      const first = text?.type === 'inline' ? text.children?.[0] : undefined;
      const sign = first?.type === 'text' ? box.exec(first.content) : null;
      const boxes = Boolean(sign);
      if (list.boxes !== boxes) {
        const kind = (type: boolean) => (type ? 'task_list' : 'bullet_list');
        if (list.boxes !== undefined)
          next.push(new state.Token(`${kind(list.boxes)}_close`, 'ul', -1));
        next.push(new state.Token(`${kind(boxes)}_open`, 'ul', 1));
        list.boxes = boxes;
      }
      if (sign) {
        first!.content = first!.content.slice(sign[0].length);
        if (!first!.content) text!.children!.shift();
        token.type = 'task_item_open';
        token.meta = { checked: sign[1] !== ' ' };
      }
    }
    if (token.type === 'list_item_close' && list?.boxes) token.type = 'task_item_close';
    next.push(token);
  });
  state.tokens = next;
}
/** A cell holds one line of words, in which other apps write a new line as `<br>`. */
function readCells(state: StateCore) {
  const next: Token[] = [];
  let isCell = false;
  for (const token of state.tokens) {
    if (/^t[hd]_open$/.test(token.type)) isCell = true;
    if (!isCell || token.type !== 'inline') {
      if (/^t[hd]_close$/.test(token.type)) isCell = false;
      next.push(token);
      continue;
    }
    token.children = token.children!.flatMap((child) => {
      if (child.type !== 'text') return child;
      return child.content.split(/<br\s*\/?>/i).flatMap((words, at) => {
        const text = new state.Token('text', '', 0);
        text.content = words;
        return [...(at ? [new state.Token('hardbreak', 'br', 0)] : []), ...(words ? [text] : [])];
      });
    });
    const line = (type: string, nesting: -1 | 1) => {
      const one = new state.Token(type, 'p', nesting);
      one.level = token.level;
      return one;
    };
    next.push(line('paragraph_open', 1), token, line('paragraph_close', -1));
  }
  state.tokens = next;
}

const aside = /^\[!([a-z][\w-]*)\]([-+]?)(?:\s+|$)/i;
/**
 * A quote that begins with `[!NOTE]` stands out, as on GitHub. With a minus behind it, it is folded under the
 * rest of that line, as in Obsidian.
 */
function readAsides(state: StateCore) {
  const next: Token[] = [];
  const kinds: string[] = [];
  const one = (type: string, nesting: -1 | 1) => new state.Token(type, 'div', nesting);
  const { tokens } = state;
  for (let at = 0; at < tokens.length; at++) {
    const token = tokens[at]!;
    next.push(token);
    if (token.type === 'blockquote_close') token.type = `${kinds.pop()}_close`;
    if (token.type !== 'blockquote_open') continue;
    const inline = tokens[at + 1]?.type === 'paragraph_open' ? tokens[at + 2] : undefined;
    const first = inline?.children?.[0];
    const sign = first?.type === 'text' ? aside.exec(first.content) : null;
    const kind = !sign ? 'blockquote' : sign[2] ? 'fold' : 'callout';
    kinds.push(kind);
    if (!sign) continue;
    token.type = `${kind}_open`;
    token.meta = { sign: sign[1]!.toUpperCase() };
    first!.content = first!.content.slice(sign[0].length);
    const children = inline!.children!.slice(first!.content ? 0 : 1);
    const end = children.findIndex(({ type }) => /^(soft|hard)break$/.test(type));
    const isBreak = kind === 'callout' && end === 0;
    const title = kind === 'fold' ? children.slice(0, end < 0 ? undefined : end) : [];
    const rest =
      kind === 'fold' ? (end < 0 ? [] : children.slice(end + 1)) : children.slice(+isBreak);
    if (kind === 'fold') {
      const words = new state.Token('inline', '', 0);
      words.children = title;
      next.push(one('fold_title_open', 1), words, one('fold_title_close', -1));
    }
    if (rest.length) {
      inline!.children = rest;
      next.push(tokens[at + 1]!, inline!, tokens[at + 3]!);
    }
    at += 3;
  }
  state.tokens = next;
}
// Before `\\<` becomes the same as `<`.
md.core.ruler.before('text_join', 'cells', readCells);
md.core.ruler.before('text_join', 'asides', readAsides);
md.core.ruler.push('boxes', readBoxes);
md.core.ruler.push('records', readRecords);

const alignOf = (token: Token) => ({
  align: /text-align:(\w+)/.exec(String(token.attrGet('style')))?.[1] ?? null,
});

const parser = new MarkdownParser(schema, md, {
  blockquote: { block: 'blockquote' },
  callout: { block: 'callout', getAttrs: ({ meta }) => meta },
  fold: { block: 'fold', getAttrs: ({ meta }) => meta },
  fold_title: { block: 'foldTitle' },
  paragraph: { block: 'paragraph' },
  list_item: { block: 'listItem' },
  bullet_list: { block: 'bulletList' },
  ordered_list: {
    block: 'orderedList',
    getAttrs: (token) => ({ start: Number(token.attrGet('start') ?? 1) }),
  },
  task_list: { block: 'taskList' },
  task_item: { block: 'taskItem', getAttrs: ({ meta }) => ({ checked: meta?.checked }) },
  heading: { block: 'heading', getAttrs: ({ tag }) => ({ level: Math.min(3, Number(tag[1])) }) },
  code_block: { block: 'codeBlock', noCloseToken: true },
  fence: {
    block: 'codeBlock',
    getAttrs: ({ info }) => ({ language: info || null }),
    noCloseToken: true,
  },
  hr: { node: 'horizontalRule' },
  table: { block: 'table' },
  thead: { ignore: true },
  tbody: { ignore: true },
  tr: { block: 'tableRow' },
  th: { block: 'tableHeader', getAttrs: alignOf },
  td: { block: 'tableCell', getAttrs: alignOf },
  hardbreak: { node: 'hardBreak' },
  // Notes of other apps end a line where the person did.
  softbreak: { node: 'hardBreak' },
  card: { node: 'card', getAttrs: ({ meta }) => meta },
  word: { node: 'word', getAttrs: ({ meta }) => meta },
  em: { mark: 'italic' },
  strong: { mark: 'bold' },
  s: { mark: 'strike' },
  link: { mark: 'link', getAttrs: (token) => ({ href: token.attrGet('href') }) },
  code_inline: { mark: 'code', noCloseToken: true },
});

const { nodes, marks } = defaultMarkdownSerializer;
const link = (state: MarkdownSerializerState, { attrs }: Doc) => {
  const { title, ...ref } = attrs as Ref & { title: string };
  state.write(`[${state.esc(title.replace(/\s+/g, ' ').trim()) || '…'}](${addressOf(ref)})`);
};
/** What would mean something else at the beginning of a line gets a backslash. */
const first = (words: string) =>
  words
    // The second line of a table.
    .replace(/^(\s*)([-|:](?=[-|:\s]*$))(?=.*-)(?=.*[|:])/, '$1\\$2')
    .replace(/^(\s*)([-+](?=\s|$)|-(?=[-\s]*$)|=(?=[=\s]*$)|>|#(?=#{0,5}(?:\s|$)))/, '$1\\$2')
    .replace(/^(\s*\d+)([.)])(?=\s|$)/, '$1\\$2');

const isCell = (state: MarkdownSerializerState) =>
  Boolean((state as unknown as { options: { isCell?: boolean } }).options.isCell);
/** The first line is always the head, because Markdown knows no table without one. */
function writeTable(state: MarkdownSerializerState, table: Doc) {
  const rows = table.children.map((row) =>
    row.children.flatMap((cell) => {
      const words = serializer.serialize(cell, { isCell: true } as object);
      // A backslash before the sign would be taken for its own.
      const safe = words.trim().replace(/(\\?)\|/g, (_, sign) => (sign ? '\\&#124;' : '\\|'));
      return [safe, ...Array<string>(Number(cell.attrs.colspan ?? 1) - 1).fill('')];
    }),
  );
  const width = Math.max(...rows.map(({ length }) => length));
  const head = table.firstChild!;
  const lines = Array.from({ length: width }, (_, at) => {
    const align = at < head.childCount ? (head.child(at).attrs.align as string | null) : null;
    return align === 'center'
      ? ':---:'
      : align === 'right'
        ? '---:'
        : align === 'left'
          ? ':---'
          : '---';
  });
  [rows[0]!, lines, ...rows.slice(1)].forEach((cells, at) => {
    if (at) state.ensureNewLine();
    const all = Array.from({ length: width }, (_, column) => cells[column] ?? '');
    state.write(`| ${all.join(' | ')} |`);
  });
  state.closeBlock(table);
}

const serializer: MarkdownSerializer = new MarkdownSerializer(
  {
    blockquote: nodes.blockquote!,
    callout(state, node) {
      state.wrapBlock('> ', null, node, () => {
        state.write(`[!${node.attrs.sign}]`);
        const { firstChild } = node;
        // A list or a table would become words of that line.
        if (firstChild?.type.name === 'paragraph' && firstChild.childCount) state.ensureNewLine();
        else state.closeBlock(node);
        state.renderContent(node);
      });
    },
    fold(state, node) {
      state.wrapBlock('> ', null, node, () => {
        const title = node.firstChild!;
        state.write(`[!${node.attrs.sign}]-${title.childCount ? ' ' : ''}`);
        state.renderInline(title);
        state.closeBlock(title);
        const empty = ({ type, childCount }: Doc) => type.name === 'paragraph' && !childCount;
        if (!node.children.slice(1).every(empty))
          node.forEach((child, _, index) => index && state.render(child, node, index));
      });
    },
    foldTitle: (state, node) => state.renderInline(node),
    paragraph: nodes.paragraph!,
    heading: nodes.heading!,
    horizontalRule: nodes.horizontal_rule!,
    text(state, node, parent, index) {
      const { inAutolink } = state as unknown as { inAutolink?: boolean };
      const starts = !index || parent.child(index - 1).type.name === 'hardBreak';
      const words = inAutolink ? node.text! : state.esc(node.text!);
      if (isCell(state)) state.text(words.replace(/<(?=br\s*\/?>)/gi, '\\<'), false);
      else state.text(starts && !inAutolink ? first(words) : words, false);
    },
    codeBlock(state, node) {
      const longest = (node.textContent.match(/`{3,}/gm) ?? []).sort().at(-1);
      const fence = longest ? `${longest}\`` : '```';
      state.write(`${fence}${node.attrs.language ?? ''}\n`);
      state.text(node.textContent, false);
      state.write('\n');
      state.write(fence);
      state.closeBlock(node);
    },
    bulletList: (state, node) => state.renderList(node, '  ', () => '- '),
    orderedList(state, node) {
      const start = Number(node.attrs.start ?? 1);
      const width = String(start + node.childCount - 1).length;
      state.renderList(node, ' '.repeat(width + 2), (at) => {
        const number = String(start + at);
        return `${' '.repeat(width - number.length)}${number}. `;
      });
    },
    table: writeTable,
    taskList: (state, node) =>
      state.renderList(node, '  ', (at) => `- [${node.child(at).attrs.checked ? 'x' : ' '}] `),
    listItem: (state, node) => state.renderContent(node),
    taskItem: (state, node) => state.renderContent(node),
    hardBreak(state, node, parent, index) {
      if (isCell(state)) return state.write('<br>');
      // At the end of a line it says nothing.
      for (let at = index + 1; at < parent.childCount; at++) {
        const after = parent.child(at);
        if (after.type === node.type) continue;
        const next = parent.child(index + 1);
        // Two of them in a row would be an empty line, which ends the paragraph.
        const follows = index > 0 && parent.child(index - 1).type !== node.type;
        const isPlain = follows && next.isText && /^\S/.test(next.text!);
        state.write(isPlain ? '\n' : '\\\n');
        return;
      }
    },
    card(state, node) {
      link(state, node);
      state.closeBlock(node);
    },
    word: link,
  },
  {
    italic: marks.em!,
    bold: marks.strong!,
    strike: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true },
    link: {
      open(state, mark, parent, index) {
        const { text, marks } = parent.child(index);
        const next = index + 1 < parent.childCount ? parent.child(index + 1) : undefined;
        // An address that stands for itself is found again without signs around it.
        const own =
          text === mark.attrs.href &&
          marks.at(-1) === mark &&
          /^https?:\/\/\S+[\w/]$/.test(text!) &&
          (!next || !next.isText || /^[\s]/.test(next.text!));
        (state as unknown as { inAutolink?: boolean }).inAutolink = own;
        return own ? '' : '[';
      },
      close(state, mark) {
        const at = state as unknown as { inAutolink?: boolean };
        const own = at.inAutolink;
        at.inAutolink = undefined!;
        return own ? '' : `](${String(mark.attrs.href).replace(/[()"\s]/g, encodeURIComponent)})`;
      },
      mixable: true,
    },
    code: marks.code!,
  },
  // Words that look like a sign of HTML or an address in brackets stay words.
  { escapeExtraCharacters: /&(?=#?\w+;)|<(?=[a-z][\w+.-]*[:@])/gi },
);

const read = new Map<string, Doc>();
/** The note as the editor holds it. The last ones stay, because the wall and the page both ask. */
export function parse(content: string): Doc {
  const known = read.get(content);
  if (known) return known;
  const doc = parser.parse(content) ?? schema.topNodeType.createAndFill()!;
  read.set(content, doc);
  if (read.size > 400) read.delete(read.keys().next().value!);
  return doc;
}

export const serialize = (doc: Doc) => serializer.serialize(doc, { tightLists: true }).trimEnd();
