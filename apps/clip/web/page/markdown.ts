/**
 * The text of a page as it is kept: Markdown, which other programs and the search of the server can
 * read too. `write` and `read` belong together. `read` is also kind to Markdown from elsewhere, and
 * knows no HTML, so nothing in a kept page can ever run.
 */
export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'strong' | 'em'; children: Inline[] }
  | { kind: 'code'; text: string }
  | { kind: 'link'; href: string; children: Inline[] }
  | { kind: 'break' };
export type Block =
  | { kind: 'heading'; level: 2 | 3 | 4; children: Inline[] }
  | { kind: 'paragraph'; children: Inline[] }
  | { kind: 'quote'; children: Block[] }
  | { kind: 'list'; ordered: boolean; start: number; items: Block[][] }
  | { kind: 'code'; language: string; text: string }
  /** `src` is the address on the site. The app keeps a copy of it beside the page. */
  | { kind: 'picture'; src: string; alt: string; caption: Inline[] }
  | { kind: 'table'; head: Inline[][]; rows: Inline[][][] }
  | { kind: 'rule' };

/** Only what a browser may open. */
export function webAddress(value: string, base?: string) {
  try {
    const url = new URL(value, base);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/** What the words of a line are without their looks. */
export const wordsOf = (inline: readonly Inline[]): string =>
  inline
    .map((one) =>
      'children' in one ? wordsOf(one.children) : one.kind === 'break' ? '\n' : one.text,
    )
    .join('');

// Writing

const escapeText = (text: string) =>
  text
    .replace(/[\\`*[\]<]/g, '\\$&')
    // Inside a word it is only a letter.
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\_');
/** What would begin a heading, a list or a quote at the start of a line. */
const escapeStart = (line: string) =>
  line.replace(/^(\s*)(?:([#>|~=+-])|(\d{1,9})([.)])(?=\s|$))/, (_, space, sign, number, dot) =>
    sign ? `${space}\\${sign}` : `${space}${number}\\${dot}`,
  );
const escapeUrl = (href: string) =>
  href.replace(/[()<>\s\\]/g, (sign) => `%${sign.charCodeAt(0).toString(16).padStart(2, '0')}`);

function writeCode(text: string) {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map(([run]) => run.length));
  const fence = '`'.repeat(longest + 1);
  const pad = /^`|`$|^ .* $/.test(text) ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}
const writeInline = (inline: readonly Inline[]): string =>
  inline
    .map((one) => {
      if (one.kind === 'text') return escapeText(one.text.replace(/\s+/g, ' '));
      if (one.kind === 'break') return '\\\n';
      if (one.kind === 'code') return writeCode(one.text.replace(/\s+/g, ' '));
      const inner = writeInline(one.children);
      if (one.kind === 'link') return `[${inner}](${escapeUrl(one.href)})`;
      const sign = one.kind === 'strong' ? '**' : '*';
      return `${sign}${inner}${sign}`;
    })
    .join('');
const writeLines = (inline: readonly Inline[]) =>
  writeInline(inline).trim().split('\n').map(escapeStart).join('\n');
const indent = (text: string, by: string) => text.replaceAll('\n', `\n${by}`).replace(/ +$/gm, '');
const writeCell = (cell: readonly Inline[]) =>
  writeInline(cell.map((one) => (one.kind === 'break' ? { kind: 'text', text: ' ' } : one)))
    .replaceAll('|', '\\|')
    .trim();

function writeBlock(block: Block): string {
  switch (block.kind) {
    case 'heading':
      return `${'#'.repeat(block.level)} ${writeInline(block.children).replaceAll('\\\n', ' ').trim()}`;
    case 'paragraph':
      return writeLines(block.children);
    case 'quote':
      return write(block.children).trimEnd().split('\n').join('\n> ').replace(/^/, '> ');
    case 'list':
      return block.items
        .map((item, index) => {
          const sign = block.ordered ? `${block.start + index}. ` : '- ';
          return sign + indent(write(item).trimEnd(), ' '.repeat(sign.length));
        })
        .join('\n');
    case 'code': {
      const longest = Math.max(2, ...[...block.text.matchAll(/`+/g)].map(([run]) => run.length));
      const fence = '`'.repeat(longest + 1);
      return `${fence}${block.language}\n${block.text}\n${fence}`;
    }
    case 'picture': {
      const alt = escapeText(block.alt.replace(/\s+/g, ' ').trim());
      const caption = writeInline(block.caption).replaceAll('\\\n', ' ').trim();
      // The caption is a line of its own right below, which every reader of Markdown shows as such.
      return `![${alt}](${escapeUrl(block.src)})${caption ? `\n*${caption.replace(/\*/g, '')}*` : ''}`;
    }
    case 'table': {
      const line = (cells: readonly (readonly Inline[])[]) =>
        `| ${cells.map(writeCell).join(' | ')} |`;
      return [
        line(block.head),
        `|${' --- |'.repeat(block.head.length)}`,
        ...block.rows.map(line),
      ].join('\n');
    }
    case 'rule':
      return '---';
  }
}
export const write = (blocks: readonly Block[]): string =>
  `${blocks.map(writeBlock).filter(Boolean).join('\n\n')}\n`;

// Reading

type Style = 'strong' | 'em' | 'link';
/** Reads until the sign that ends the styles around it. */
class Line {
  at = 0;
  constructor(readonly text: string) {}
  read(around: readonly Style[] = []): Inline[] {
    const found: Inline[] = [];
    const { text } = this;
    let words = '';
    const flush = () => {
      if (words) found.push({ kind: 'text', text: words });
      words = '';
    };
    while (this.at < text.length) {
      const sign = text[this.at]!;
      if (sign === '\\') {
        const next = text[this.at + 1];
        this.at += 2;
        if (next === '\n') {
          flush();
          found.push({ kind: 'break' });
        } else
          words += next === undefined ? '\\' : /[!-/:-@[-`{-~]/.test(next) ? next : `\\${next}`;
      } else if (sign === '`') {
        const [fence] = /^`+/.exec(text.slice(this.at))!;
        const end = this.find(fence, this.at + fence.length);
        if (end < 0) {
          words += fence;
          this.at += fence.length;
          continue;
        }
        const inner = text.slice(this.at + fence.length, end);
        flush();
        found.push({ kind: 'code', text: /^ .*[^ ].* $/.test(inner) ? inner.slice(1, -1) : inner });
        this.at = end + fence.length;
      } else if (sign === '*') {
        const isDouble = text[this.at + 1] === '*';
        const kind = isDouble ? 'strong' : 'em';
        const [size, last] = [isDouble ? 2 : 1, around.at(-1)];
        // Two signs end one style each when both are open.
        if (last === 'em' && around.includes('strong') && isDouble) {
          flush();
          return found;
        }
        if (last === kind) {
          flush();
          return found;
        }
        const start = this.at;
        this.at += size;
        const children = around.includes(kind) ? [] : this.read([...around, kind]);
        const isClosed = text.startsWith(isDouble ? '**' : '*', this.at);
        if (isClosed && children.length) {
          this.at += size;
          flush();
          found.push({ kind, children });
        } else {
          words += text.slice(start, start + size);
          this.at = start + size;
        }
      } else if (sign === ']' && around.at(-1) === 'link') {
        flush();
        return found;
      } else if (sign === '[' && !around.includes('link')) {
        const start = this.at;
        this.at++;
        const children = this.read([...around, 'link']);
        const target =
          /^\]\(\s*<?([^()<>\s]*(?:\([^()\s]*\)[^()<>\s]*)*)>?(?:\s+"[^"]*")?\s*\)/.exec(
            text.slice(this.at),
          );
        if (!target) {
          words += '[';
          this.at = start + 1;
          continue;
        }
        this.at += target[0].length;
        const href = webAddress(target[1]!);
        flush();
        if (href && children.length) found.push({ kind: 'link', href, children });
        else found.push(...children);
      } else if (sign === '\n') {
        words = `${words.trimEnd()} `;
        this.at++;
      } else {
        words += sign;
        this.at++;
      }
    }
    flush();
    return found;
  }
  private find(fence: string, from: number) {
    for (const { 0: run, index } of this.text.slice(from).matchAll(/`+/g))
      if (run.length === fence.length) return from + index;
    return -1;
  }
}
const readInline = (text: string) => new Line(text.trim()).read();

const patterns = {
  heading: /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/,
  fence: /^ {0,3}(`{3,}|~{3,})\s*([\w+#.-]*)/,
  rule: /^ {0,3}(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/,
  quote: /^ {0,3}> ?/,
  item: /^( {0,3})([-*+]|\d{1,9}[.)])( +|$)/,
  picture: /^!\[((?:\\.|[^\]\\])*)\]\(\s*<?([^()<>\s]+)>?(?:\s+"([^"]*)")?\s*\)$/,
  table: /^ {0,3}\|.*\|\s*$/,
  tableRule: /^ {0,3}\|(?:\s*:?-{3,}:?\s*\|)+\s*$/,
};
const isBlank = (line: string | undefined) => !line?.trim();
const startsBlock = (line: string) =>
  patterns.heading.test(line) ||
  patterns.fence.test(line) ||
  patterns.rule.test(line) ||
  patterns.quote.test(line) ||
  patterns.picture.test(line.trim()) ||
  patterns.item.test(line);
const cellsOf = (line: string) =>
  line
    .trim()
    .slice(1, -1)
    .split(/(?<!\\)\|/)
    .map(readInline);

function readLines(lines: readonly string[]): Block[] {
  const blocks: Block[] = [];
  let at = 0;
  while (at < lines.length) {
    const line = lines[at]!;
    if (isBlank(line)) {
      at++;
      continue;
    }
    const heading = patterns.heading.exec(line);
    if (heading) {
      const level = Math.min(4, Math.max(2, heading[1]!.length)) as 2 | 3 | 4;
      blocks.push({ kind: 'heading', level, children: readInline(heading[2]!) });
      at++;
      continue;
    }
    const fence = patterns.fence.exec(line);
    if (fence) {
      const sign = fence[1]!;
      const text: string[] = [];
      for (at++; at < lines.length && !lines[at]!.trim().startsWith(sign); at++)
        text.push(lines[at]!);
      at++;
      blocks.push({ kind: 'code', language: fence[2] ?? '', text: text.join('\n') });
      continue;
    }
    if (patterns.rule.test(line)) {
      blocks.push({ kind: 'rule' });
      at++;
      continue;
    }
    if (patterns.quote.test(line)) {
      const inner: string[] = [];
      for (; at < lines.length && patterns.quote.test(lines[at]!); at++)
        inner.push(lines[at]!.replace(patterns.quote, ''));
      blocks.push({ kind: 'quote', children: readLines(inner) });
      continue;
    }
    const picture = patterns.picture.exec(line.trim());
    if (picture) {
      const src = webAddress(picture[2]!);
      at++;
      const below = /^\*((?:\\.|[^*\\])+)\*$/.exec(lines[at]?.trim() ?? '');
      if (below) at++;
      const caption = below?.[1] ?? picture[3];
      if (src)
        blocks.push({
          kind: 'picture',
          src,
          alt: wordsOf(readInline(picture[1]!)),
          caption: caption ? readInline(caption) : [],
        });
      continue;
    }
    if (patterns.table.test(line) && patterns.tableRule.test(lines[at + 1] ?? '')) {
      const head = cellsOf(line);
      const rows: Inline[][][] = [];
      for (at += 2; at < lines.length && patterns.table.test(lines[at]!); at++)
        rows.push(cellsOf(lines[at]!));
      blocks.push({ kind: 'table', head, rows });
      continue;
    }
    const item = patterns.item.exec(line);
    if (item) {
      const ordered = /\d/.test(item[2]!);
      const items: Block[][] = [];
      while (at < lines.length) {
        const next = patterns.item.exec(lines[at]!);
        if (!next || /\d/.test(next[2]!) !== ordered || patterns.rule.test(lines[at]!)) break;
        const width = next[0].length || 2;
        const inner = [lines[at]!.slice(width)];
        for (at++; at < lines.length; at++) {
          const more = lines[at]!;
          // An empty line belongs to the item when more of it follows.
          if (isBlank(more)) {
            const after = lines.slice(at).find((one) => !isBlank(one));
            if (after === undefined || !/^ {2,}/.test(after)) break;
            inner.push('');
          } else if (/^ */.exec(more)![0].length >= Math.min(width, 2))
            inner.push(more.replace(new RegExp(`^ {0,${width}}`), ''));
          else if (patterns.item.test(more) || startsBlock(more) || isBlank(lines[at - 1])) break;
          else inner.push(more);
        }
        items.push(readLines(inner));
        const following = lines.slice(at).findIndex((one) => !isBlank(one));
        if (following > 0 && patterns.item.test(lines[at + following]!)) at += following;
      }
      blocks.push({ kind: 'list', ordered, start: ordered ? parseInt(item[2]!, 10) : 1, items });
      continue;
    }
    const text = [line];
    for (at++; at < lines.length && !isBlank(lines[at]) && !startsBlock(lines[at]!); at++)
      text.push(lines[at]!);
    const children = readInline(text.map((one) => one.trimStart()).join('\n'));
    if (children.length) blocks.push({ kind: 'paragraph', children });
  }
  return blocks;
}
export const read = (markdown: string): Block[] =>
  readLines(markdown.replace(/\r\n?/g, '\n').replaceAll('\t', '    ').split('\n'));

/**
 * The words of each part in the order in which the page shows them. Joined without anything in
 * between they are the letters that a place in the text counts.
 */
export function passages(blocks: readonly Block[]): string[] {
  return blocks.flatMap((block): string[] => {
    switch (block.kind) {
      case 'heading':
      case 'paragraph':
        return [wordsOf(block.children)];
      case 'quote':
        return passages(block.children);
      case 'list':
        return block.items.flatMap(passages);
      case 'code':
        return [block.text];
      case 'picture':
        return block.caption.length ? [wordsOf(block.caption)] : [];
      case 'table':
        return [block.head, ...block.rows].flat().map(wordsOf);
      case 'rule':
        return [];
    }
  });
}
export const pictures = (blocks: readonly Block[]): string[] =>
  blocks.flatMap((block) =>
    block.kind === 'picture'
      ? [block.src]
      : block.kind === 'quote'
        ? pictures(block.children)
        : block.kind === 'list'
          ? block.items.flatMap(pictures)
          : [],
  );
