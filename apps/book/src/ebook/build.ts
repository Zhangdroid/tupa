import { headingOf } from './text';

/**
 * A book comes from anywhere, so nothing of it goes on the page as it is. Its text is built again
 * from the elements below, without scripts, styles, addresses or names of its own.
 */
const kept = new Set(
  'p h1 h2 h3 h4 h5 h6 blockquote ul ol li dl dt dd em i strong b small sub sup s u br hr pre code cite q figure figcaption table caption thead tbody tr td th ruby rt rp'.split(
    ' ',
  ),
);
const blocks = new Set(
  'div section article main aside header footer nav center address details summary body'.split(' '),
);
const dropped = new Set(
  'head script style template iframe object embed noscript audio video canvas form input button select textarea math link meta title'.split(
    ' ',
  ),
);
const holdsBlocks = (name: string) =>
  blocks.has(name) || /^(?:ul|ol|dl|table|thead|tbody|tr|blockquote|figure)$/.test(name);
const xlink = 'http://www.w3.org/1999/xlink';

export interface Piece {
  root: HTMLElement;
  /** The headings that stand in it, with their places from its start. */
  titles: { title: string; depth: number; at: number }[];
}
export interface Built {
  /** One for most files. A file that holds a whole novel comes in many. */
  pieces: Piece[];
  /** Where each named place begins, in letters from the start of the file. */
  anchors: Map<string, number>;
  /** The words of a named place that is short and stands alone, such as a footnote. */
  notes: Map<string, string>;
}
type Resolve = (link: string) => { path: string; anchor: string };

export const imagesOf = (root: HTMLElement) => [
  ...root.querySelectorAll<HTMLImageElement>('img[data-path]'),
];

/** A piece that is longer than this is slow to lay out on a phone. */
export const longest = 24_000;
const blank = /^[\s\u3000]+/;
const isInline = (node: Node) =>
  node.nodeType === Node.TEXT_NODE ||
  /^(?:em|i|strong|b|small|sub|sup|s|u|code|cite|q|a|ruby|img|wbr)$/.test(
    node.nodeName.toLowerCase(),
  );

/** Some books have no paragraphs, only a line break behind each. */
function paragraphsOf(root: HTMLElement) {
  for (const box of [root, ...root.querySelectorAll('div')]) {
    const breaks = [...box.children].filter(({ localName }) => localName === 'br').length;
    // Short lines are a poem or an address.
    if (breaks < 3 || box.textContent.length / breaks < 16) continue;
    let own: HTMLElement | undefined;
    for (const node of [...box.childNodes]) {
      if (isInline(node)) {
        if (!own) {
          own = document.createElement('p');
          node.before(own);
        }
        own.append(node);
      } else {
        own = undefined;
        if (node.nodeName.toLowerCase() === 'br') node.remove();
      }
    }
  }
}

/** The first line of a paragraph is set in by the page already, so spaces for it go away. */
function trim(root: HTMLElement) {
  for (const block of root.querySelectorAll('p, h1, h2, h3, h4, h5, h6, div')) {
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      node.data = node.data.replace(blank, '');
      if (node.data) break;
    }
  }
}

/** Boxes in boxes are opened until every part is small enough. */
function unitsOf(root: Node): Node[] {
  return [...root.childNodes].flatMap((node) =>
    node.nodeName.toLowerCase() === 'div' && node.textContent!.length > longest / 6
      ? unitsOf(node)
      : [node],
  );
}
const headings = 'h1, h2, h3';
const wordsOf = (node: Node) => node.textContent!.replace(/\s+/g, ' ').trim();

export function build(source: string, resolve: Resolve): Built {
  const parser = new DOMParser();
  let page = parser.parseFromString(source, 'application/xhtml+xml');
  // Many books are not as strict as they should be.
  if (page.getElementsByTagName('parsererror').length || !page.getElementsByTagName('body').length)
    page = parser.parseFromString(source, 'text/html');
  const root = document.createElement('div');
  const named = new Map<string, Element>();

  const link = (value: string, use: (found: ReturnType<Resolve>) => void) => {
    try {
      use(resolve(value));
    } catch {
      // An address that is none leads nowhere.
    }
  };
  const picture = (from: Element, into: HTMLElement) => {
    const address =
      from.getAttribute('src') ??
      from.getAttributeNS(xlink, 'href') ??
      from.getAttribute('xlink:href') ??
      from.getAttribute('href');
    if (!address || /^[a-z]+:/i.test(address)) return;
    link(address, ({ path }) => {
      const image = document.createElement('img');
      image.dataset.path = path;
      image.alt = from.getAttribute('alt') ?? '';
      into.append(image);
    });
  };
  const walk = (from: Node, into: HTMLElement, isPlain: boolean, depth: number) => {
    for (const node of from.childNodes) {
      if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE) {
        let text = node.nodeValue ?? '';
        if (!isPlain) {
          // The line breaks of the source are not part of the text.
          if (!/[^\s]/.test(text) && holdsBlocks(from.nodeName.toLowerCase())) continue;
          text = text.replace(/[ \t\r\n\f]+/g, ' ');
        }
        if (!text) continue;
        into.append(text);
        continue;
      }
      if (node.nodeType !== Node.ELEMENT_NODE || depth > 100) continue;
      const element = node as Element;
      const name = element.localName.toLowerCase();
      const id = element.getAttribute('id') ?? (name === 'a' ? element.getAttribute('name') : null);
      // The place moves with the text around it until everything stands where it belongs.
      if (id && !named.has(id)) {
        const flag = document.createElement('wbr');
        named.set(id, flag);
        into.append(flag);
      }
      if (dropped.has(name)) continue;
      if (name === 'img' || name === 'image') {
        picture(element, into);
        continue;
      }
      let next = into;
      if (name === 'a') {
        const address = element.getAttribute('href');
        const made = document.createElement('a');
        if (address && /^https?:/i.test(address)) {
          made.href = address;
          made.target = '_blank';
          made.rel = 'noopener noreferrer';
        } else if (address && !/^[a-z]+:/i.test(address))
          link(address, ({ path, anchor }) => {
            made.dataset.to = anchor ? `${path}#${anchor}` : path;
            if (isSign(element)) made.dataset.note = '';
            made.tabIndex = 0;
            made.setAttribute('role', 'link');
          });
        if (made.href || made.dataset.to) next = made;
      } else if (kept.has(name)) next = document.createElement(name);
      else if (blocks.has(name)) next = document.createElement('div');
      if (next !== into) into.append(next);
      walk(element, next, isPlain || name === 'pre', depth + 1);
    }
  };
  const body = page.getElementsByTagName('body')[0];
  if (body) walk(body, root, false, 0);
  paragraphsOf(root);
  trim(root);
  if (!root.querySelector(headings))
    for (const block of root.querySelectorAll('p, div')) {
      const words = wordsOf(block);
      if (block.querySelector('p, div, img') || headingOf(words) === undefined) continue;
      const heading = document.createElement('h2');
      heading.append(...block.childNodes);
      block.replaceWith(heading);
    }

  // ---------- cut into pieces ----------
  const roots = [root];
  if (root.textContent.length > longest * 1.5) {
    roots.length = 0;
    let size = 0;
    for (const unit of unitsOf(root)) {
      const { length } = unit.textContent!;
      const isTitle = unit instanceof Element && unit.matches(headings);
      if (!roots.length || size + length > longest || (isTitle && size > longest / 6)) {
        roots.push(document.createElement('div'));
        size = 0;
      }
      roots.at(-1)!.append(unit);
      size += length;
    }
  }

  // ---------- say where everything is ----------
  const anchors = new Map<string, number>();
  const notes = new Map<string, string>();
  const names = new Map([...named].map(([id, flag]) => [flag, id]));
  let start = 0;
  const pieces = roots.map((root): Piece => {
    const titles: Piece['titles'] = [];
    const walker = document.createTreeWalker(root);
    const blocks: { element: Element; at: number }[] = [];
    let at = 0;
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.nodeType === Node.TEXT_NODE) {
        at += (node as Text).data.length;
        continue;
      }
      const element = node as Element;
      if (/^(?:p|li|dd|div|td)$/.test(element.localName)) blocks.push({ element, at });
      if (element.matches(headings) && wordsOf(element))
        titles.push({ title: wordsOf(element), depth: Number(element.localName[1]), at });
      const id = names.get(element);
      if (id === undefined) continue;
      anchors.set(id, start + at);
      const near = blocks.findLast(({ element }) => element.contains(node));
      const next = element.nextElementSibling;
      const own =
        next && /^(?:p|li|dd|div|ol|ul|dl)$/.test(next.localName)
          ? next
          : near && at - near.at < 5
            ? near.element
            : undefined;
      const words = own && own.textContent.replace(/[ \t\n]+/g, ' ').trim();
      if (words && words.length <= 700) notes.set(id, words);
    }
    for (const flag of root.querySelectorAll('wbr')) flag.remove();
    root.normalize();
    start += at;
    return { root, titles };
  });
  return { pieces, anchors, notes };
}

/** The small sign that stands for a note: a number, a star or a picture. */
const isSign = (link: Element) =>
  /noteref|footnote/.test(
    `${link.getAttribute('epub:type')} ${link.getAttribute('class')} ${link.getAttribute('role')}`,
  ) ||
  /^[[【（(〔]?(?:\d{1,3}|[*＊†‡注註]|注?\s?\d{1,3}|[①-⑳])[\]】）)〕]?$/.test(
    link.textContent.trim(),
  ) ||
  (!link.textContent.trim() && link.querySelector('img') !== null);
