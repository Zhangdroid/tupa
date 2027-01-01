import { Readability } from '@mozilla/readability';
import { isSigned, withoutAround } from './around';
import { type Block, type Inline, passages, webAddress, wordsOf } from './markdown';

export interface Article {
  title: string;
  /** The name of the site, such as “The Atlantic”. */
  site: string;
  author: string;
  /** The day when it came out, or empty. */
  published: string;
  language: string;
  excerpt: string;
  /** The picture that the site itself shows when someone shares the page. */
  cover: string;
  /** Empty when the page has no text to read. */
  blocks: Block[];
  letters: number;
  minutes: number;
}

/** Turns the bytes of a page into text. Old pages say in their first lines how they are written. */
export function decode(bytes: ArrayBuffer, type = '') {
  const start = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  const mark = start[0] === 0xff && start[1] === 0xfe ? 'utf-16le' : undefined;
  const said =
    mark ??
    /charset=["']?([\w-]+)/i.exec(type)?.[1] ??
    /<meta[^>]+charset=["']?([\w-]+)/i.exec(
      new TextDecoder('windows-1252').decode(bytes.slice(0, 4096)),
    )?.[1] ??
    'utf-8';
  try {
    // GB18030 knows every sign of the smaller ones, and many pages use signs that those lack.
    return new TextDecoder(/^gb/i.test(said) ? 'gb18030' : said).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

const cjk = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/g;
/** Whole minutes, at least one. 400 signs or 230 words take about one. */
export function minutesOf(text: string) {
  const signs = text.match(cjk)?.length ?? 0;
  const words =
    text.replace(cjk, ' ').match(/[\p{L}\p{N}]+(?:['’.,-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
  return Math.max(1, Math.round(signs / 400 + words / 230));
}

// From the page to blocks

const blockNames = new Set(
  (
    'ADDRESS ARTICLE ASIDE BLOCKQUOTE BODY CENTER DD DETAILS DIV DL DT FIELDSET FIGCAPTION FIGURE FOOTER ' +
    'FORM H1 H2 H3 H4 H5 H6 HEADER HR LI MAIN NAV OL P PRE SECTION SUMMARY TABLE TBODY TD TFOOT TH ' +
    'THEAD TR UL IMG PICTURE IFRAME VIDEO'
  ).split(' '),
);
const skipped = new Set(
  'SCRIPT STYLE TEMPLATE NOSCRIPT BUTTON INPUT SELECT TEXTAREA SVG CANVAS OBJECT EMBED AUDIO LINK META HEAD TITLE RP'.split(
    ' ',
  ),
);
/** Pictures that say nothing: signs of the site, buttons and what counts the visitors. */
const signs =
  /avatar|placeholder|(?:^|[/_-])(?:spacer|blank|pixel|rss|advertisement|share|print|logo-(?:twitter|facebook))[\w-]*\.(?:gif|png|svg)$/i;
const nameOf = (node: Node) => node.nodeName.toUpperCase();
const isElement = (node: Node): node is Element => node.nodeType === 1;
const hasBlocks = (node: Element): boolean =>
  [...node.childNodes].some(
    (child) => isElement(child) && (blockNames.has(nameOf(child)) || hasBlocks(child)),
  );

/** Joins what belongs together and drops empty parts and the space around the line. */
function tidy(inline: readonly Inline[]): Inline[] {
  const joined: Inline[] = [];
  for (const one of inline) {
    const last = joined.at(-1);
    if (one.kind === 'text') {
      let text = one.text.replace(/[\s\u200b\ufeff]+/g, ' ');
      const before = last && (last.kind === 'break' ? ' ' : wordsOf([last]).at(-1));
      if (!last || before === ' ') text = text.trimStart();
      if (!text) continue;
      if (last?.kind === 'text') last.text += text;
      else joined.push({ kind: 'text', text });
    } else if ('children' in one) {
      const children = tidy(one.children);
      if (children.length) joined.push({ ...one, children });
    } else if (one.kind !== 'code' || one.text) joined.push({ ...one });
  }
  for (let last = joined.at(-1); last; last = joined.at(-1)) {
    if (last.kind === 'text') last.text = last.text.trimEnd();
    if (last.kind !== 'break' && (last.kind !== 'text' || last.text)) break;
    joined.pop();
  }
  while (joined[0]?.kind === 'break') joined.shift();
  return joined;
}
/** Space at the edge of a bold word goes outside of it, or it is not bold in Markdown. */
function around(children: Inline[], make: (inner: Inline[]) => Inline): Inline[] {
  const text = wordsOf(children);
  if (!text.trim()) return children;
  const inner = tidy(children);
  return [
    ...(/^\s/.test(text) ? [{ kind: 'text', text: ' ' } as const] : []),
    make(inner),
    ...(/\s$/.test(text) ? [{ kind: 'text', text: ' ' } as const] : []),
  ];
}
const styled = (kind: 'strong' | 'em', children: Inline[]) =>
  around(children, (inner) => ({ kind, children: inner }));
const without = (kind: Inline['kind'], inline: Inline[]): Inline[] =>
  inline.flatMap((one) =>
    'children' in one
      ? one.kind === kind
        ? without(kind, one.children)
        : [{ ...one, children: without(kind, one.children) }]
      : [one],
  );

class Page {
  constructor(
    readonly base: string,
    readonly own: string,
  ) {}

  inline(node: Node): Inline[] {
    if (node.nodeType === 3) return [{ kind: 'text', text: node.textContent ?? '' }];
    if (!isElement(node)) return [];
    const name = nameOf(node);
    if (skipped.has(name)) return [];
    if (name === 'BR') return [{ kind: 'break' }];
    const children = () => [...node.childNodes].flatMap((child) => this.inline(child));
    if (name === 'B' || name === 'STRONG') return styled('strong', without('strong', children()));
    if (name === 'I' || name === 'EM' || name === 'CITE')
      return styled('em', without('em', children()));
    if (name === 'CODE' || name === 'KBD' || name === 'SAMP' || name === 'TT') {
      const text = (node.textContent ?? '').replace(/\s+/g, ' ');
      return text.trim() ? [{ kind: 'code', text }] : [];
    }
    // The sign beside a heading that is there to copy its address.
    if (name === 'A' && /^[#¶§🔗]$/u.test((node.textContent ?? '').trim())) return [];
    if (name === 'RT') return [{ kind: 'text', text: `(${node.textContent})` }];
    if (name === 'A') {
      const href = webAddress(node.getAttribute('href') ?? '', this.base);
      const inner = without('link', children());
      // A link inside of the page, such as to a footnote, leads nowhere here.
      if (!href || href.split('#')[0] === this.own) return inner;
      return around(inner, (inner) => ({ kind: 'link', href, children: inner }));
    }
    return children();
  }

  blocks(node: Element): Block[] {
    const found: Block[] = [];
    let line: Inline[] = [];
    const flush = () => {
      // Two breaks in a row are how old pages begin a paragraph.
      const parts: Inline[][] = [[]];
      line.forEach((one, index) => {
        if (one.kind === 'break' && line[index - 1]?.kind === 'break') parts.push([]);
        else parts.at(-1)!.push(one);
      });
      for (const part of parts) {
        const children = tidy(part);
        if (wordsOf(children).trim()) found.push({ kind: 'paragraph', children });
      }
      line = [];
    };
    for (const child of node.childNodes) {
      if (
        isElement(child) &&
        !skipped.has(nameOf(child)) &&
        (blockNames.has(nameOf(child)) || hasBlocks(child))
      ) {
        flush();
        found.push(...this.block(child));
      } else {
        const next = this.inline(child);
        // A gap between two breaks is no text.
        if (!(line.at(-1)?.kind === 'break' && !wordsOf(next).trim() && next[0]?.kind === 'text'))
          line.push(...next);
      }
    }
    flush();
    return found;
  }

  picture(node: Element, caption: Inline[] = []): Block[] {
    const image = nameOf(node) === 'IMG' ? node : node.querySelector('img');
    const src = image && webAddress(sourceOf(image, node), this.base);
    if (!image || !src) return [];
    // A dot that counts visitors, or a sign in the text.
    const isSmall = ['width', 'height'].some((side) => {
      const size = Number(image.getAttribute(side) ?? 99);
      return size > 0 && size < 40;
    });
    if (isSmall || signs.test(src.split('?')[0]!)) return [];
    const alt = image.getAttribute('alt')?.trim() ?? '';
    // Some sites write the name of the file there.
    const isName = /^https?:\/\/|^\S+\.(?:jpe?g|png|gif|webp)$/i.test(alt);
    return [{ kind: 'picture', src, alt: isName ? '' : alt, caption }];
  }

  block(node: Element): Block[] {
    const name = nameOf(node);
    if (/^H[1-6]$/.test(name)) {
      const children = without('strong', without('link', tidy(this.inline(node))));
      const level = Math.min(4, Math.max(2, Number(name[1]))) as 2 | 3 | 4;
      const pictures = [...node.querySelectorAll('img')].flatMap((one) => this.picture(one));
      return [
        ...(wordsOf(children).trim() ? [{ kind: 'heading', level, children } as const] : []),
        ...pictures,
      ];
    }
    switch (name) {
      case 'IMG':
      case 'PICTURE':
        return this.picture(node);
      case 'HR':
        return [{ kind: 'rule' }];
      case 'FIGURE': {
        const words = node.querySelector('figcaption');
        const caption = words ? without('em', tidy(this.inline(words))) : [];
        const images = [...node.querySelectorAll('img')];
        if (!images.length) return this.blocks(node);
        // The words belong to the last picture of a group.
        return images.flatMap((one, index) =>
          this.picture(one, index === images.length - 1 ? caption : []),
        );
      }
      case 'IFRAME':
      case 'VIDEO': {
        const href = webAddress(
          node.getAttribute('src') ?? node.querySelector('source')?.getAttribute('src') ?? '',
          this.base,
        );
        if (!href) return [];
        const text = node.getAttribute('title')?.trim() || new URL(href).hostname;
        const link: Inline = {
          kind: 'link',
          href,
          children: [{ kind: 'text', text: `▶ ${text}` }],
        };
        return [{ kind: 'paragraph', children: [link] }];
      }
      case 'BLOCKQUOTE': {
        const children = this.blocks(node);
        return children.length ? [{ kind: 'quote', children }] : [];
      }
      case 'PRE': {
        for (const line of node.querySelectorAll('br')) line.replaceWith('\n');
        // Some sites put each line into an element of its own.
        const lines = [...node.querySelectorAll('div, li, p, code')];
        if (lines.length > 1 && !node.textContent?.includes('\n'))
          for (const line of lines) if (!line.querySelector('div, li, p, code')) line.append('\n');
        const text = (node.textContent ?? '').replace(/^\n+|\s+$/g, '');
        const language = /\blang(?:uage)?-([\w+#.-]+)/.exec(
          `${node.className} ${node.querySelector('code')?.className ?? ''}`,
        )?.[1];
        return text ? [{ kind: 'code', language: language ?? '', text }] : [];
      }
      case 'UL':
      case 'OL': {
        const items = [...node.children]
          .map((item) => (nameOf(item) === 'LI' ? this.blocks(item) : this.block(item)))
          .filter((item) => item.length > 0);
        const start = Number(node.getAttribute('start') ?? 1);
        return items.length
          ? [{ kind: 'list', ordered: name === 'OL', start: start > 0 ? start : 1, items }]
          : [];
      }
      case 'TABLE':
        return this.table(node);
      default:
        return this.blocks(node);
    }
  }

  table(node: Element): Block[] {
    const rows = [...node.querySelectorAll('tr')]
      .filter((row) => row.closest('table') === node)
      .map((row) => [...row.children].filter((cell) => /^T[DH]$/.test(nameOf(cell))));
    const width = Math.max(0, ...rows.map((row) => row.length));
    // Old pages put their whole text into a table to place it.
    const isLayout =
      width < 2 ||
      rows.length < 2 ||
      rows.some((row) =>
        row.some((cell) => cell.querySelector('table, ul, ol, pre, blockquote, img')),
      );
    if (isLayout) return rows.flat().flatMap((cell) => this.blocks(cell));
    const cells = rows.map((row) =>
      Array.from({ length: width }, (_, at) => (row[at] ? tidy(this.inline(row[at])) : [])),
    );
    const [head, ...rest] = cells as [Inline[][], ...Inline[][][]];
    return [{ kind: 'table', head: head.map((cell) => without('strong', cell)), rows: rest }];
  }
}

/** Many sites put the real address elsewhere, until someone has scrolled to the picture. */
function sourceOf(image: Element, around: Element) {
  const sets = [image.getAttribute('srcset'), image.getAttribute('data-srcset')];
  if (nameOf(around) === 'PICTURE')
    sets.push(...[...around.querySelectorAll('source')].map((one) => one.getAttribute('srcset')));
  const lazy = ['data-src', 'data-original', 'data-actualsrc', 'data-lazy-src', 'data-croporisrc']
    .map((name) => image.getAttribute(name))
    .find((value) => value && !value.startsWith('data:'));
  const own = image.getAttribute('src') ?? '';
  if (lazy) return lazy;
  // The widest one that is not larger than a screen needs.
  const choices = sets
    .flatMap((set) => set?.split(/,\s+/) ?? [])
    .map((one) => one.trim().split(/\s+/))
    .map(([src = '', size = '1x']) => ({
      src,
      width: size.endsWith('w') ? parseInt(size) : parseFloat(size) * 800,
    }))
    .filter(({ src, width }) => src && !src.startsWith('data:') && width <= 2000)
    .sort((a, b) => b.width - a.width);
  if (own && !own.startsWith('data:') && !choices.length) return own;
  return choices[0]?.src ?? (own.startsWith('data:') ? '' : own);
}

const dayIn = (value: string | null | undefined) => {
  const [day] = /\b(?:19|20)\d\d-\d\d-\d\d\b/.exec(value ?? '') ?? [];
  if (day) return day;
  const [, year, month, date] =
    /((?:19|20)\d\d)[年/.](\d{1,2})[月/.](\d{1,2})(?!\d)/.exec(value ?? '') ?? [];
  if (year) return `${year}-${month!.padStart(2, '0')}-${date!.padStart(2, '0')}`;
  // The day as it is written, so it is read back in the same time zone.
  const time = new Date(value ?? '');
  if (!(time.getTime() > 0)) return '';
  const two = (part: number) => String(part).padStart(2, '0');
  return `${time.getFullYear()}-${two(time.getMonth() + 1)}-${two(time.getDate())}`;
};
const months = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
const dayInWords = (text: string) =>
  dayIn(
    new RegExp(
      `\\b(?:${months} \\d{1,2},? |\\d{1,2} ${months} )(?:19|20)\\d\\d|(?:19|20)\\d\\d(?:年\\d{1,2}月|-\\d\\d-)\\d{1,2}`,
      'i',
    ).exec(text)?.[0],
  );
/** Sites say when a page came out in many ways. The address often knows as well. */
const dayOf = (url: string) =>
  /\/((?:19|20)\d\d)[/-]?(0[1-9]|1[0-2])[/-]?(0[1-9]|[12]\d|3[01])(?=[/_.-]|$)/
    .exec(URL.canParse(url) ? new URL(url).pathname : '')
    ?.slice(1)
    .join('-') ||
  dayIn(/\/((?:19|20)\d\d\/[a-z]{3}\/\d{1,2})\//i.exec(url)?.[1]?.replaceAll('/', ' '));
const clean = (value: string | null | undefined) =>
  (value ?? '').replace(/[\s\u200b\ufeff]+/g, ' ').trim();
/** “www.example.com” is “example.com”. */
export const hostOf = (url: string) =>
  URL.canParse(url) ? new URL(url).hostname.replace(/^(?:www|m|mobile)\./, '') : '';

/** Only the name, without the day, the time and the buttons that stand in the same line. */
function nameIn(line: string, names: string[]) {
  const end = new RegExp(
    `\\s*(?:[|•·]|\\bon (?=${months} \\d)|\\b${months} \\d|\\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\\b|\\d{1,4}[-/.:年]\\d|\\b(?:published|updated|follow @)).*`,
    'i',
  );
  const name = line
    .replace(/^(?:(?:by|von|par|por)\b|作者|文)?\s*[:：|｜/]?\s*/i, '')
    .replace(end, '')
    .replace(/^https?:\/\/\S+$/, '')
    .replace(/[\s,，]+$/, '');
  const plain = (text: string) => text.replace(/^www\./i, '').toLowerCase();
  const isNobody =
    /^(?:authors?|admin|editor|staff|作者|编辑|小编)$/i.test(name) ||
    names.some((one) => plain(one) === plain(name));
  return isNobody || name.length > 80 ? '' : name;
}

interface Said {
  title: string;
  published: string;
  text: string;
}
/** What the page tells search engines. Pages that a script builds often hold their text only there. */
function saidBy(document: Document): Said {
  const said = { title: '', published: '', text: '' };
  const look = (value: unknown, depth = 0) => {
    if (!value || typeof value !== 'object' || depth > 4) return;
    if (Array.isArray(value)) return value.forEach((one) => look(one, depth + 1));
    const one = value as Record<string, unknown>;
    if (/Article|BlogPosting|Report/.test(String(one['@type']))) {
      const text = (name: string) => (typeof one[name] === 'string' ? one[name] : '');
      said.title ||= clean(text('headline') || text('name'));
      said.published ||= dayIn(text('datePublished'));
      if (text('articleBody').length > said.text.length) said.text = text('articleBody');
    }
    look(one['@graph'], depth + 1);
    look(one.mainEntity, depth + 1);
  };
  for (const script of document.querySelectorAll('script[type="application/ld+json"]'))
    try {
      look(JSON.parse(script.textContent ?? ''));
    } catch {
      // Written by hand, with a comma too many. The page itself is still there.
    }
  return said;
}

const isWiki = (document: Document) => !!document.body?.classList.contains('mediawiki');
/** Names that many sites give to the element with their text. The first one that is there once. */
const roots = [
  '[itemprop="articleBody"], #js_content, #artibody, #article, #article_content, #content_views',
  '.article-body, .article__body, .entry-content, .post-content, .post-body, .entryPage',
]
  .join()
  .split(/,\s*/);
const rootOf = (document: Document) => {
  for (const name of roots) {
    const [one, ...others] = document.querySelectorAll(name);
    if (one && !others.length && clean(one.textContent).length >= 140) return one;
  }
  return undefined;
};
const packed = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, '');

/**
 * Finds the element with the text. The guess looks at the whole page. Where the site itself names
 * the element, the guess is made again inside of it, if it missed the text or took more than that.
 */
function find(document: Document, excerpt: string) {
  const parse = (document: Document) =>
    new Readability(document, {
      charThreshold: 200,
      keepClasses: true,
      // The element itself is what is read, not its text.
      serializer: (node) => node as unknown as string,
    }).parse();
  const copy = rootOf(document) && (document.cloneNode(true) as Document);
  const first = parse(document);
  const own = copy && rootOf(copy);
  if (!own) return first;
  const taken = packed(first?.textContent);
  const all = packed(own.textContent);
  const longest = [...own.querySelectorAll('p')]
    .map((one) => packed(one.textContent))
    .reduce((a, b) => (b.length > a.length ? b : a), '');
  const isMissed = !taken.includes((longest || all).slice(0, 60));
  if (!isMissed && all.length < taken.length / 2) return first;
  copy.body.replaceChildren(own);
  const second = parse(copy);
  if (!second || (!isMissed && packed(second.textContent).length < all.length / 2)) return first;
  // The first sentences often stand above the element, in larger letters.
  const lead = packed(excerpt);
  const isLeadLost =
    lead.length > 40 && taken.includes(lead) && !packed(second.textContent).includes(lead);
  const { byline, siteName, title } = first ?? {};
  return { ...second, byline, siteName, title, lead: isLeadLost ? excerpt : '' };
}

/** Makes a page simpler, where many sites do the same thing in a way that is only for the screen. */
function prepare(document: Document) {
  const drop = [
    // Wikipedia: links to change the page, numbers of the sources and boxes with more links.
    '.mw-editsection, .mw-jump-link, .mw-cite-backlink, .navbox, sup.reference',
    // The numbers beside lines of code, and the button that copies them.
    'td.gutter, .highlight .gutter, .lineno, .linenos, .line-numbers-rows, .hljs-ln-numbers, .pre-numbering, pre button',
  ];
  for (const one of document.querySelectorAll(drop.join())) one.remove();
  // A box that asks for help with the page, and the long list of sources that nothing points to now.
  if (isWiki(document)) {
    const boxes = '.ambox, .side-box, .sistersitebox, .noprint, .reflist, .mw-references-wrap';
    for (const box of document.querySelectorAll(boxes)) box.remove();
  }
  // Paragraphs of old pages end at two breaks. The guess looks for them, but not beside this one.
  for (const font of document.querySelectorAll('font')) {
    const span = document.createElement('span');
    span.append(...font.childNodes);
    font.replaceWith(span);
  }
  for (const video of document.querySelectorAll('lite-youtube[videoid]')) {
    const frame = document.createElement('iframe');
    frame.setAttribute('src', `https://www.youtube.com/watch?v=${video.getAttribute('videoid')}`);
    frame.setAttribute('title', video.getAttribute('title') ?? 'YouTube');
    video.replaceWith(frame);
  }
  // Of the box with facts beside an article, the picture is worth reading on.
  for (const box of document.querySelectorAll('table.infobox')) {
    const image = box.querySelector('img');
    if (image) box.replaceWith(image);
    else box.remove();
  }
  const put = (one: Element, name: 'code' | 'span', text: string) => {
    const next = document.createElement(name);
    next.textContent = text;
    one.replaceWith(next);
  };
  for (const one of document.querySelectorAll('.katex, .mwe-math-element, [data-tex]')) {
    const text =
      one.getAttribute('data-tex') ??
      one.querySelector('annotation[encoding="application/x-tex"]')?.textContent ??
      one.querySelector('img')?.getAttribute('alt');
    if (text) put(one, 'code', text.replace(/^\{\\displaystyle (.*)\}$/s, '$1').trim());
  }
  for (const one of document.querySelectorAll(
    'img[alt][class*="emoji" i], img[alt][src*="/emoji/"]',
  ))
    put(one, 'span', one.getAttribute('alt')!);
}

/** “A walk in the woods | The Daily” is only the walk. */
function withoutSite(title: string, [site, host, heading]: [string, string, string]) {
  const at = /\s+[|｜·•—–-]\s+|\s*[_｜|]\s*/g;
  const plain = (text: string) => text.replace(/[\s.]/g, '').toLowerCase();
  let cut = title;
  for (const { index, 0: sign } of [...title.matchAll(at)].reverse()) {
    const [start, end] = [title.slice(0, index), title.slice(index + sign.length)];
    if (start.length < 2) break;
    const isSite = [site, host].some((name) => name && plain(end).startsWith(plain(name)));
    if (isSite || start === heading) cut = start;
  }
  // “标题_频道_站名”
  if (cut !== title) cut = cut.replace(/_\p{Script=Han}{2,6}$/u, '');
  // “标题-站名” has no space around the sign. Between Latin letters it would be part of a word.
  const [, start, end] = /^(.+[^\w\s])-([^-]+)$|^(.+)-([^-\w]+)$/.exec(cut)?.filter(Boolean) ?? [];
  if (start && end && (plain(end) === plain(site) || start === heading)) cut = start;
  // “The Daily | A walk in the woods”
  const front = /^(.{2,40}?)\s*[|｜»:：]\s+(?=\S)/.exec(cut);
  if (front && site && plain(front[1]!) === plain(site)) cut = cut.slice(front[0].length);
  return cut;
}

/** Text in the order it is read, without anything that does not say something. */
function polish(all: Block[], title: string, author: string, cover: string): Block[] {
  const blocks = withoutAround(all, title, author);
  const [first] = blocks;
  // The title stands above the text already.
  const kept =
    first?.kind === 'heading' && clean(wordsOf(first.children)) === title
      ? blocks.slice(1)
      : blocks;
  const seen = new Set<string>();
  const result = kept.filter((block, index) => {
    if (block.kind === 'rule') return index > 0 && index < kept.length - 1;
    if (block.kind !== 'picture') return true;
    if (seen.has(block.src)) return false;
    seen.add(block.src);
    return true;
  });
  // The cover stands above the text as well.
  const [top] = result;
  return top?.kind === 'picture' && !top.caption.length && top.src === cover
    ? result.slice(1)
    : result;
}

/**
 * Finds the article in a page. `document` comes from `DOMParser`, where nothing runs and nothing is
 * loaded. It is changed on the way, so it is of no use afterwards.
 */
export function articleOf(document: Document, url: string): Article {
  const said = saidBy(document);
  const meta = (...names: string[]) => {
    for (const name of names) {
      const found = clean(
        document
          .querySelector(`meta[property="${name}"], meta[name="${name}"], meta[itemprop="${name}"]`)
          ?.getAttribute('content'),
      );
      if (found) return found;
    }
    return '';
  };
  const image = meta('og:image', 'og:image:url', 'twitter:image', 'twitter:image:src');
  const cover = image && webAddress(image, url);
  const facts = {
    title:
      meta('og:title', 'twitter:title') ||
      said.title ||
      clean(document.querySelector('title')?.textContent),
    site: meta('og:site_name', 'application-name'),
    author: meta('author', 'article:author', 'og:article:author'),
    published: dayIn(
      meta('article:published_time', 'og:published_time', 'datePublished', 'date', 'dc.date') ||
        document.querySelector('[itemprop="datePublished"]')?.getAttribute('datetime') ||
        said.published ||
        document.querySelector('time[datetime]')?.getAttribute('datetime'),
    ),
    language: document.documentElement.getAttribute('lang') ?? '',
    excerpt: meta('og:description', 'description', 'twitter:description'),
  };
  // WeChat writes these two into the page and nowhere else.
  const account = clean(document.querySelector('#js_name')?.textContent);
  const isWeChat = hostOf(url) === 'mp.weixin.qq.com';
  if (isWeChat) {
    document.querySelector('#js_content')?.removeAttribute('style');
    const seconds = [...document.querySelectorAll('script')]
      .map((script) => /\bct\s*=\s*["'](\d{10})["']/.exec(script.textContent ?? '')?.[1])
      .find(Boolean);
    // The day in China, where it was sent.
    if (seconds)
      facts.published = new Date((Number(seconds) + 8 * 3600) * 1000).toISOString().slice(0, 10);
  }
  // An encyclopedia has thousands of authors, and the day when its first line was written says little.
  const wiki = isWiki(document) && /(?:^|\.)wikipedia\.org$/.test(hostOf(url));
  const written = document.querySelector('.published, .entry-date, [class*="publish" i]');
  const day = dayInWords(
    clean(written?.getAttribute('title') || written?.textContent).slice(0, 40),
  );
  prepare(document);
  const heading = clean(document.querySelector('h1')?.textContent);
  // Pictures that wait for a script would be thrown away as empty.
  for (const image of document.querySelectorAll('img')) {
    const src = sourceOf(image, image.closest('picture') ?? image);
    if (src) image.setAttribute('src', src);
    image.removeAttribute('srcset');
  }
  const found = find(document, facts.excerpt);
  const title = clean(facts.title || found?.title) || hostOf(url);
  // “汇编语言入门 - 阮一峰的网络日志” says the name of the site, if nothing else does.
  const last =
    heading && title.startsWith(heading)
      ? /^\s*[-–—|｜_·]\s*([^|｜_]{2,40})$/.exec(title.slice(heading.length))?.[1]
      : '';
  const site =
    (isWeChat && account) ||
    (wiki && 'Wikipedia') ||
    // “少数派 - 高品质数字消费指南” is a name and what it promises.
    clean(facts.site || found?.siteName || last)
      .split(/\s+[-–—|｜]\s+/)[0]!
      .slice(0, 80);
  const short = wiki
    ? title.replace(/\s[-–—]\s[^-–—]+$/, '')
    : withoutSite(title, [site, hostOf(url), heading]);
  const root = found?.content as unknown as Element | undefined;
  const all = root ? new Page(url, url.split('#')[0]!).blocks(root) : [];
  const signed = all.slice(0, 4).find(isSigned);
  const byline = clean(found?.byline || facts.author || (signed && passages([signed])[0]));
  const author = wiki ? '' : nameIn(byline, [site, hostOf(url)]);
  if (found && 'lead' in found && found.lead)
    all.unshift({ kind: 'paragraph', children: [{ kind: 'text', text: found.lead }] });
  let blocks = polish(all, short, author, cover ?? '');
  // What is left of the parts that only held the sources.
  if (wiki)
    blocks = blocks.filter((one, at) => {
      const next = blocks[at + 1];
      return one.kind !== 'heading' || next?.kind !== 'heading' || next.level > one.level;
    });
  if (said.text.length > 400 && passages(blocks).join('').length < said.text.length / 3)
    blocks = said.text
      .split(/\n+/)
      .map(clean)
      .filter(Boolean)
      .map((text) => ({ kind: 'paragraph', children: [{ kind: 'text', text }] }));
  const text = passages(blocks).join('');
  // A list of links or a note about cookies is no article.
  if (text.length < 140) blocks = [];
  const letters = blocks.length ? text.length : 0;
  return {
    title: short.slice(0, 300),
    site: site || hostOf(url),
    author,
    published: wiki
      ? ''
      : facts.published || dayIn(found?.publishedTime) || dayInWords(byline) || dayOf(url) || day,
    language: clean(facts.language || found?.lang).slice(0, 20),
    excerpt: clean(facts.excerpt || found?.excerpt).slice(0, 400),
    cover: cover ?? '',
    blocks,
    letters,
    minutes: letters ? minutesOf(text) : 0,
  };
}
