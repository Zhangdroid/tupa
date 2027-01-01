import { build, imagesOf, longest } from './build';
import { chaptersOf, decodeText, factsOf, type Part, headingOf } from './text';
import { openZip, type Archive } from './zip';

/** One file of a book, or one chapter of a text. It is laid out on its own. */
export interface Section {
  /** How many letters stand before it in the whole book. */
  start: number;
  letters: number;
  /** A fresh copy to put on the page, without anything that could run or load. */
  make: () => HTMLElement;
  /** The words alone, to search in. */
  text: () => string;
}
export interface Chapter {
  title: string;
  depth: number;
  /** The place of its first letter in the whole book. */
  at: number;
}
export interface Ebook {
  title: string;
  author: string;
  language: string;
  cover: Blob | undefined;
  letters: number;
  sections: Section[];
  chapters: Chapter[];
  /** How many files of the book are damaged, so that their pages are missing. */
  lost: number;
  /** The place that a link inside the book leads to. */
  find: (link: string) => number | undefined;
  /** The words of the footnote that a link leads to. */
  noteAt: (link: string) => string | undefined;
  /** The address of a picture inside the book, until `close`. */
  picture: (path: string) => Promise<string | undefined>;
  close: () => void;
}

/** Why a file cannot be read, for the words that someone sees. */
export type Trouble = 'locked' | 'kind' | 'broken';
export class Unreadable extends Error {
  constructor(readonly trouble: Trouble) {
    super(trouble);
  }
}

export const accepted = '.epub,.txt,application/epub+zip,text/plain';
const isZip = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b;

/** Opens an EPUB or a text file. The bytes say which one it is, not the name. */
export async function openEbook(file: Blob, name: string): Promise<Ebook> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (isZip(bytes)) {
    try {
      return await openEpub(openZip(bytes), name);
    } catch (error) {
      if (error instanceof Unreadable) throw error;
      console.error(error);
      throw new Unreadable('broken');
    }
  }
  const head = String.fromCharCode(...bytes.subarray(0, 80));
  // Kindle books, PDF and Word files say so in their first bytes.
  if (
    /^(?:%PDF|\xd0\xcf\x11\xe0|\{\\rtf|\x89PNG|\xff\xd8\xff|GIF8)/.test(head) ||
    /BOOKMOBI|TPZ3/.test(head)
  )
    throw new Unreadable('kind');
  return openText(decodeText(bytes), name);
}

/** About as many letters as one printed page holds. */
export const pagesOf = ({ letters, language }: Pick<Ebook, 'letters' | 'language'>) =>
  Math.max(1, Math.round(letters / (/^(?:zh|ja|ko)/.test(language) ? 500 : 1700)));

const languageOf = (text: string) => {
  const probe = text.slice(0, 20_000);
  const share = (sign: RegExp) => (probe.match(sign)?.length ?? 0) / (probe.length || 1);
  if (share(/[\u3041-\u30f6]/g) > 0.1) return 'ja';
  if (share(/[\uac00-\ud7a3]/g) > 0.1) return 'ko';
  return share(/[\u4e00-\u9fff]/g) > 0.2 ? 'zh' : '';
};

/** A chapter that never ends is laid out in pieces, so that a phone keeps up. */
function* pieces({ title, paragraphs }: Part) {
  let own: string[] = [];
  let size = 0;
  let head = title;
  for (const paragraph of paragraphs) {
    if (size > longest) {
      yield { title: head, paragraphs: own };
      [own, size, head] = [[], 0, ''];
    }
    own.push(paragraph);
    size += paragraph.length;
  }
  yield { title: head, paragraphs: own };
}

export function openText(text: string, name: string): Ebook {
  const facts = factsOf(name, text);
  const parts = chaptersOf(text, facts.title);
  const sections: Section[] = [];
  const chapters: Chapter[] = [];
  let start = 0;
  for (const part of parts) {
    if (part.title) chapters.push({ title: part.title, depth: part.depth, at: start });
    for (const { title, paragraphs } of pieces(part)) {
      const letters = [title, ...paragraphs].reduce((sum, { length }) => sum + length, 0);
      sections.push({
        ...{ start, letters },
        text: () => [title, ...paragraphs].join(''),
        make: () => {
          const root = document.createElement('div');
          if (title)
            root.append(Object.assign(document.createElement('h2'), { textContent: title }));
          root.append(
            ...paragraphs.map((words) =>
              Object.assign(document.createElement('p'), { textContent: words }),
            ),
          );
          return root;
        },
      });
      start += letters;
    }
  }
  if (!start) throw new Unreadable('broken');
  return {
    ...facts,
    language: languageOf(text),
    cover: undefined,
    letters: start,
    ...{ sections, chapters, lost: 0 },
    find: () => undefined,
    noteAt: () => undefined,
    picture: async () => undefined,
    close: () => {},
  };
}

/** Many lists are not as strict as they should be: a bare “&”, a space before the first line. */
function parseXml(text: string): Document {
  const parse = (text: string) => new DOMParser().parseFromString(text, 'application/xml');
  const isBroken = (page: Document) => page.getElementsByTagName('parsererror').length > 0;
  // XML knows five names of signs, and a browser drops the others without a word.
  text = text.replace(
    /&(?!(?:amp|lt|gt|quot|apos);)[a-z]+\d*;/gi,
    (sign) => new DOMParser().parseFromString(sign, 'text/html').documentElement.textContent,
  );
  const strict = parse(text);
  if (!isBroken(strict)) return strict;
  const mended = parse(
    text
      .slice(Math.max(0, text.indexOf('<')))
      .replace(/<!DOCTYPE[^>[]*(?:\[[^\]]*\])?[^>]*>/i, '')
      // oxlint-disable-next-line no-control-regex -- these signs are what makes it invalid
      .replace(/[\0-\x08\x0b\x0c\x0e-\x1f]/g, '')
      .replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);)/gi, '&amp;'),
  );
  return isBroken(mended) ? new DOMParser().parseFromString(text, 'text/html') : mended;
}
const all = (root: Document | Element, name: string) => {
  const found = [...root.getElementsByTagNameNS('*', name)];
  // Read as HTML, the name keeps what stands before its colon.
  return found.length
    ? found
    : [...root.getElementsByTagName('*')].filter(({ localName }) => localName.endsWith(`:${name}`));
};

/** Some lists do not say that a file is a picture. */
function imageType(bytes: Uint8Array) {
  const head = String.fromCharCode(...bytes.subarray(0, 12));
  if (head.startsWith('\x89PNG')) return 'image/png';
  if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (head.startsWith('GIF8')) return 'image/gif';
  return /^RIFF.{4}WEBP$/s.test(head) ? 'image/webp' : '';
}

/** Paths inside the file, such as `../Images/a%20b.jpg` seen from `OEBPS/Text/one.xhtml`. */
function resolve(from: string, link: string) {
  const url = new URL(link, `epub:///${from.split('/').map(encodeURIComponent).join('/')}`);
  const path = url.pathname.replace(/^\/+/, '');
  const plain = (value: string) => {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  };
  return { path: plain(path), anchor: plain(url.hash.slice(1)) };
}

async function openEpub(zip: Archive, name: string): Promise<Ebook> {
  // Some makers write other cases in the list than in the zip.
  const lower = new Map(zip.names.map((one) => [one.toLowerCase(), one]));
  /** One damaged file is no reason to lose the whole book. */
  const read = (path: string) =>
    zip.read(lower.get(path.toLowerCase()) ?? path).catch((error: unknown) => {
      console.warn(path, error);
      return undefined;
    });
  const readText = async (path: string) => {
    const bytes = await read(path);
    return bytes && decodeText(bytes);
  };
  const container = await readText('META-INF/container.xml');
  const root =
    (container && all(parseXml(container), 'rootfile')[0]?.getAttribute('full-path')) ||
    // A Mac puts hidden files beside those that it packs again.
    zip.names.find((one) => /\.opf$/i.test(one) && !/(?:^|\/)(?:__MACOSX\/|\._)/.test(one));
  if (!root) throw new Unreadable('kind');
  const locks = await readText('META-INF/encryption.xml');
  // Hidden fonts are common and do no harm. Hidden pages need a key that only the shop has.
  if (
    locks &&
    all(parseXml(locks), 'CipherReference').some((one) =>
      /\.(?:x?html?|xml)$/i.test(one.getAttribute('URI') ?? ''),
    )
  )
    throw new Unreadable('locked');
  const description = parseXml((await readText(root)) ?? '');
  const items = new Map(
    all(description, 'item').map((item) => {
      const get = (key: string) => item.getAttribute(key) ?? '';
      return [
        get('id'),
        {
          ...resolve(root, get('href')),
          type: get('media-type'),
          properties: get('properties').split(/\s+/),
        },
      ] as const;
    }),
  );
  const spine = all(description, 'itemref')
    .filter((one) => one.getAttribute('linear') !== 'no')
    .flatMap((one) => items.get(one.getAttribute('idref') ?? '') ?? []);
  // Without an order the one of the list is the best guess.
  if (!spine.length)
    spine.push(
      ...[...items.values()].filter(
        ({ type, properties }) => /html/.test(type) && !properties.includes('nav'),
      ),
    );

  const anchors = new Map<string, number>();
  const sections: Section[] = [];
  const notes = new Map<string, string>();
  const titles: Chapter[] = [];
  let start = 0;
  let lost = 0;
  for (const { path } of spine) {
    const text = await readText(path);
    if (!text) {
      lost++;
      continue;
    }
    const made = build(text, (link) => resolve(path, link));
    if (made.pieces.every(({ root }) => !root.textContent.trim() && !imagesOf(root).length))
      continue;
    anchors.set(path, start);
    for (const [id, offset] of made.anchors) anchors.set(`${path}#${id}`, start + offset);
    for (const [id, words] of made.notes) notes.set(`${path}#${id}`, words);
    const found = made.pieces.flatMap(({ titles }) => titles);
    const top = Math.min(...found.map(({ depth }) => depth));
    for (const { root, titles: own } of made.pieces) {
      const words = root.textContent;
      for (const { title, depth, at } of own)
        // A chapter of a common book has one file, and its other headings are parts of it.
        if (
          made.pieces.length > 1
            ? depth <= top + 1
            : own[0]!.at === at ||
              (depth === top && (spine.length === 1 || headingOf(title) !== undefined))
        )
          titles.push({
            ...{ title, at: start + at },
            depth: made.pieces.length > 1 ? depth - top : 0,
          });
      sections.push({
        ...{ start, letters: words.length },
        text: () => words,
        make: () => root.cloneNode(true) as HTMLElement,
      });
      start += words.length;
    }
  }
  if (!sections.length) throw new Unreadable('broken');

  const find = (link: string) => anchors.get(link) ?? anchors.get(link.split('#')[0]!);
  const listed = await contentsOf();
  const meta = (key: string) =>
    all(description, key)
      .map((one) => one.textContent.trim())
      .find(Boolean) ?? '';
  const facts = factsOf(name);
  const title = meta('title');
  const told = meta('language');
  const seen = languageOf(
    sections
      .slice(0, 40)
      .map(({ text }) => text())
      .join(''),
  );
  const addresses = new Map<string, Promise<string | undefined>>();
  const typeOf = new Map([...items.values()].map(({ path, type }) => [path, type]));

  return {
    title: !title || /^(?:unknown|untitled|未知|无标题|無標題)$/i.test(title) ? facts.title : title,
    author:
      all(description, 'creator')
        .map((one) => one.textContent.trim())
        .filter(Boolean)
        .slice(0, 3)
        .join(', ') || facts.author,
    // Many Chinese books say that they are English, because their maker did.
    language: seen && !told.toLowerCase().startsWith(seen) ? seen : told,
    cover: await coverOf(),
    ...{ letters: start, lost },
    sections,
    // Some lists name only the cover and the start.
    chapters: listed.length > 2 || listed.length >= titles.length ? listed : titles,
    find,
    noteAt: (link) => notes.get(link),
    picture(path) {
      const known = addresses.get(path);
      if (known) return known;
      const next = read(path).then((bytes) => {
        const named = typeOf.get(path) ?? '';
        const type = named.startsWith('image/') ? named : bytes ? imageType(bytes) : '';
        // As the source of an <img> even an SVG can neither run nor load anything.
        return bytes && type.startsWith('image/')
          ? URL.createObjectURL(new Blob([bytes], { type }))
          : undefined;
      });
      addresses.set(path, next);
      return next;
    },
    close: () => {
      for (const one of addresses.values())
        void one.then(
          (url) => url && URL.revokeObjectURL(url),
          () => {},
        );
      addresses.clear();
    },
  };

  async function contentsOf(): Promise<Chapter[]> {
    const found: Chapter[] = [];
    const add = (title: string, depth: number, from: string, link: string | null | undefined) => {
      const { path, anchor } = link ? resolve(from, link) : { path: '', anchor: '' };
      const at = path ? find(anchor ? `${path}#${anchor}` : path) : undefined;
      const words = title.replace(/\s+/g, ' ').trim();
      if (words && at !== undefined) found.push({ title: words, depth: Math.min(depth, 3), at });
    };
    const nav = [...items.values()].find(({ properties }) => properties.includes('nav'));
    const page = nav && (await readText(nav.path));
    if (nav && page) {
      const lists = all(parseXml(page), 'nav');
      const list =
        lists.find((one) => /\btoc\b/.test(one.getAttributeNS(ops, 'type') ?? '')) ?? lists[0];
      const walk = (items: Element, depth: number) => {
        for (const item of items.children) {
          const own = [...item.children];
          const label = own.find(({ localName }) => localName === 'a' || localName === 'span');
          if (label) add(label.textContent, depth, nav.path, label.getAttribute('href'));
          const inner = own.find(({ localName }) => localName === 'ol');
          if (inner && depth < 8) walk(inner, depth + 1);
        }
      };
      const first = list && all(list, 'ol')[0];
      if (first) walk(first, 0);
    }
    if (found.length) return found;
    const ncx = [...items.values()].find(({ type }) => type === 'application/x-dtbncx+xml');
    const map = ncx && (await readText(ncx.path));
    if (ncx && map)
      for (const point of all(parseXml(map), 'navPoint')) {
        let depth = 0;
        for (let up = point.parentElement; up?.localName === 'navPoint'; up = up.parentElement)
          depth++;
        const label = all(point, 'text')[0]?.textContent ?? '';
        add(label, depth, ncx.path, all(point, 'content')[0]?.getAttribute('src'));
      }
    return found;
  }

  async function coverOf() {
    const named = all(description, 'meta')
      .find((one) => one.getAttribute('name') === 'cover')
      ?.getAttribute('content');
    const pictures = [...items.values()].filter(({ type }) => type.startsWith('image/'));
    const item =
      pictures.find(({ properties }) => properties.includes('cover-image')) ??
      pictures.find((one) => one === items.get(named ?? '')) ??
      pictures.find(({ path }) => /cover/i.test(path));
    const bytes = item && (await read(item.path));
    return bytes && new Blob([bytes], { type: item.type });
  }
}
const ops = 'http://www.idpf.org/2007/ops';
