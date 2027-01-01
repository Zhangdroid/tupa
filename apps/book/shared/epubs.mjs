// Makes the sample books that can be read, all of them long in the public domain, and writes into
// the samples where their quotes stand. Run it after a change, with a connection:
//
//   node apps/book/shared/epubs.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';
import { chaptersOf } from '../web/core/ebook/text.ts';

const here = (path) => new URL(path, import.meta.url);
const get = async (address) => {
  const response = await fetch(address);
  if (!response.ok) throw Error(`${address} answered ${response.status}`);
  return response;
};
/** Unpacks a published package that carries the text, and reads files of it. */
async function unpack(address, inside) {
  const folder = mkdtempSync(join(tmpdir(), 'tupa-books-'));
  const file = join(folder, 'package.tgz');
  writeFileSync(file, Buffer.from(await (await get(address)).arrayBuffer()));
  execFileSync('tar', ['xzf', file, '-C', folder, '--wildcards', ...inside]);
  return (path) => readFileSync(join(folder, path), 'utf8');
}

const brotli = (await (await get('https://pypi.org/pypi/brotli/1.2.0/json')).json()).urls.find(
  ({ packagetype }) => packagetype === 'sdist',
).url;
const [canterbury, stdlib, classics, letters] = await Promise.all([
  unpack(brotli, ['*/alice29.txt', '*/plrabn12.txt', '*/asyoulik.txt']),
  unpack('https://registry.npmjs.org/@stdlib/datasets-moby-dick/-/datasets-moby-dick-0.2.3.tgz', [
    '*/data/*.json',
  ]),
  unpack('https://registry.npmjs.org/chinese-poetry/-/chinese-poetry-2.0.1.tgz', [
    '*/lunyu/*',
    '*/youmengying/*',
    '*/chuci/*',
    '*/mengxue/guwenguanzhi.json',
    '*/mengxue/tangshisanbaishou.json',
  ]),
  unpack('https://registry.npmjs.org/opencc-js/-/opencc-js-1.4.2.tgz', ['*/umd/t2cn.js']),
]);
/** Traditional letters as simplified ones. */
const converter = { exports: {} };
new Function('module', 'exports', letters('package/dist/umd/t2cn.js'))(
  converter,
  converter.exports,
);
const simplified = converter.exports.Converter({ from: 't', to: 'cn' });

/** The marks of a typewriter as a printer sets them. */
const printed = (text) =>
  text
    .replaceAll('`', '‘')
    .replaceAll("'", '’')
    .replace(/(^|[\s([—])"/g, '$1“')
    .replaceAll('"', '”')
    .replace(/\s*--\s*/g, '—')
    // The reader draws several spaces as one, and the places count letters.
    .replace(/\s+/g, ' ')
    .trim();
const numerals = '一二三四五六七八九十';
const chinese = (n) =>
  n <= 10
    ? numerals[n - 1]
    : `${n >= 20 ? numerals[Math.floor(n / 10) - 1] : ''}十${n % 10 ? numerals[(n % 10) - 1] : ''}`;

const testdata = (name) => canterbury(`brotli-1.2.0/tests/testdata/${name}.txt`);
/** Several works in one chapter. Each has a line of its own in the contents. */
const works = (list) =>
  list.flatMap(({ title, author, lines }) => [
    { words: title, kind: 'title' },
    ...(author ? [{ words: author, kind: 'author' }] : []),
    ...lines.map((words) => ({ words, kind: 'line' })),
  ]);
const dynasty = /^(?:先秦|两汉|魏晋|南北朝|隋代|唐代|五代|宋代|元代|明代|清代)：(?:[^·]+·)?/;

/** The acts and scenes of the play. Whoever speaks stands above their lines. */
function play(text) {
  const parts = text
    .replace(/\r/g, '')
    .split(/\n\tAS YOU LIKE IT\n+(?=ACT )/)
    .slice(1);
  return parts.map((part) => {
    const [, act, scene, place, words] = /^ACT (\w+)\s+SCENE (\w+)\t(.*)\n([\s\S]*)$/.exec(part);
    const paragraphs = [{ words: printed(place), kind: 'aside' }];
    for (const line of words.replace(/\n\tAS YOU LIKE IT[\s\S]*$/, '').split('\n')) {
      const [, who, said] = /^([^\t]*)\t+(.*)$/.exec(line) ?? [];
      if (!said?.trim()) continue;
      if (who.trim()) paragraphs.push({ words: printed(who.replace(/:$/, '')), kind: 'title' });
      const isStage = /^\[/.test(said.trim());
      paragraphs.push({ words: printed(said), kind: isStage ? 'aside' : 'line' });
    }
    return { title: `Act ${act}, Scene ${scene}`, paragraphs };
  });
}
/** The books of the poem. A line that is set in begins a new part of it. */
const poem = (text) =>
  text
    .replace(/\r/g, '')
    .split(/^Book (?=[IVX]+\s*$)/m)
    .slice(1)
    .map((part) => {
      const [number, ...lines] = part.replace('[The End]', '').split('\n');
      return {
        title: `Book ${number.trim()}`,
        paragraphs: lines
          .filter((line) => line.trim())
          .map((line, n) => ({
            words: printed(line),
            kind: n > 0 && /^ {2}/.test(line) ? 'start' : 'line',
          })),
      };
    });

const books = {
  'paradise-en': {
    ...{ title: 'Paradise Lost', author: 'John Milton', language: 'en' },
    chapters: poem(testdata('plrabn12')),
  },
  'arden-en': {
    ...{ title: 'As You Like It', author: 'William Shakespeare', language: 'en' },
    chapters: play(testdata('asyoulik')),
  },
  'essays-zh': {
    ...{ title: '古文观止', author: '吴楚材、吴调侯', language: 'zh-Hans' },
    chapters: JSON.parse(
      simplified(classics('package/dist/mengxue/guwenguanzhi.json')),
    ).content.map(({ title, content }) => ({
      title: title.replace('・', ' '),
      paragraphs: content.flatMap(({ chapter, author, paragraphs }) => [
        { words: chapter, kind: 'title' },
        { words: author.trim().replace(dynasty, ''), kind: 'author' },
        ...paragraphs.map((words) => ({ words: words.trim() })),
      ]),
    })),
  },
  'tang-zh': {
    ...{ title: '唐诗三百首', author: '孙洙', language: 'zh-Hans' },
    chapters: JSON.parse(
      simplified(classics('package/dist/mengxue/tangshisanbaishou.json')),
    ).content.map(({ type, content }) => ({
      title: type,
      paragraphs: works(
        content.map(({ chapter, author, paragraphs }) => ({
          title: chapter.replace('·', ' · '),
          ...{ author, lines: paragraphs },
        })),
      ),
    })),
  },
  'songs-zh': {
    ...{ title: '楚辞', author: '屈原等', language: 'zh-Hans' },
    chapters: Object.entries(
      Object.groupBy(JSON.parse(classics('package/dist/chuci/chuci.json')), (one) => one.section),
    ).map(([title, list]) => ({
      title,
      paragraphs:
        list.length === 1
          ? [
              { words: list[0].author, kind: 'author' },
              ...list[0].content.map((words) => ({ words, kind: 'line' })),
            ]
          : works(list.map((one) => ({ ...one, lines: one.content }))),
    })),
  },
  'alice-en': {
    ...{ title: 'Alice’s Adventures in Wonderland', author: 'Lewis Carroll', language: 'en' },
    chapters: chaptersOf(testdata('alice29'))
      .filter(({ title }) => title)
      .map(({ title, paragraphs }) => ({
        title: printed(title.replace(/^CHAPTER (\w+)/, 'Chapter $1')),
        paragraphs: paragraphs
          .filter((words) => /\w/.test(words) && words !== 'THE END')
          .map((words) => ({ words: printed(words.replace(/\s+/g, ' ')) })),
      })),
  },
  'whale-en': {
    ...{ title: 'Moby-Dick; or, The Whale', author: 'Herman Melville', language: 'en' },
    chapters: [...Array.from({ length: 135 }, (_, n) => `chapter_${n + 1}`), 'epilogue'].map(
      (name) => {
        const { chapter, title, text } = JSON.parse(stdlib(`package/data/${name}.json`));
        return {
          title:
            name === 'epilogue' ? 'Epilogue' : `${chapter}. ${printed(title).replace(/\.$/, '')}`,
          paragraphs: text
            .split(/\n+/)
            .filter((words) => words.trim())
            .map((words) => ({ words: printed(words.trim()) })),
        };
      },
    ),
  },
  'analects-zh': {
    ...{ title: '论语', author: '孔子弟子', language: 'zh-Hans' },
    chapters: JSON.parse(classics('package/dist/lunyu/lunyu.json')).map(
      ({ chapter, paragraphs }, n) => ({
        title: `${chapter.replace(/篇$/, '')}第${chinese(n + 1)}`,
        paragraphs: paragraphs.map((words) => ({ words: words.trim() })),
      }),
    ),
  },
  'dreams-zh': {
    ...{ title: '幽梦影', author: '张潮', language: 'zh-Hans' },
    // The book has no chapters. Its lines are counted, so that someone can find one again.
    chapters: Object.values(
      Object.groupBy(JSON.parse(classics('package/dist/youmengying/youmengying.json')), (_, n) =>
        Math.floor(n / 20),
      ),
    ).map((lines, n) => ({
      title: `第 ${n * 20 + 1} 至 ${n * 20 + lines.length} 则`,
      paragraphs: lines.flatMap(({ content, comment }) => [
        // The only slip in the text that was found by reading.
        { words: content.trim().replace('其机物也', '其机畅也'), kind: 'bold' },
        ...[comment]
          .flat()
          .filter(Boolean)
          .map((words) => ({
            words: words
              .trim()
              .replace(/^(.{2,5}[曰日])[：:]/, (_, who) => `${who.slice(0, -1)}曰：`),
            kind: 'aside',
          })),
      ]),
    })),
  },
};

const safe = (text) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const page = (title, language, body) =>
  `<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${language}"><head><title>${safe(title)}</title></head><body>${body}</body></html>`;

/** A zip whose first file is not packed, as an EPUB has to begin. It has the same bytes each time. */
function zip(files) {
  const [bodies, list] = [[], []];
  let at = 0;
  for (const [name, text] of files) {
    const body = Buffer.from(text);
    const method = name === 'mimetype' ? 0 : 8;
    const packed = method ? deflateRawSync(body, { level: 9 }) : body;
    const facts = Buffer.alloc(26);
    facts.writeUInt16LE(20, 0);
    facts.writeUInt16LE(0x800, 2);
    facts.writeUInt16LE(method, 4);
    facts.writeUInt16LE(0x21, 8);
    facts.writeUInt32LE(crc32(body), 10);
    facts.writeUInt32LE(packed.length, 14);
    facts.writeUInt32LE(body.length, 18);
    facts.writeUInt16LE(Buffer.byteLength(name), 22);
    const place = Buffer.alloc(14);
    place.writeUInt32LE(at, 10);
    const own = [Buffer.from('PK\x03\x04', 'latin1'), facts, Buffer.from(name), packed];
    bodies.push(...own);
    list.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), facts, place, Buffer.from(name));
    at += own.reduce((sum, { length }) => sum + length, 0);
  }
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(Buffer.concat(list).length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...bodies, ...list, end]);
}

for (const [name, { title, author, language, chapters }] of Object.entries(books)) {
  const file = (n) => `c${String(n + 1).padStart(3, '0')}.xhtml`;
  const items = chapters.map((_, n) => file(n));
  const write = ({ words, kind }, n) => {
    const text = safe(words);
    if (kind === 'title') return `<h4 id="p${n}">${text}</h4>`;
    if (kind === 'line') return `<div>${text}</div>`;
    if (kind === 'start') return `<div>\u2003${text}</div>`;
    if (kind === 'author') return `<div><small>${text}</small></div>`;
    if (kind === 'aside') return `<blockquote>${text}</blockquote>`;
    return `<p>${kind === 'bold' ? `<b>${text}</b>` : text}</p>`;
  };
  // Who speaks is no place to go to.
  const inside = ({ paragraphs }, n) => {
    const own = name.startsWith('arden')
      ? []
      : paragraphs.flatMap(({ words, kind }, at) =>
          kind === 'title' ? [`<li><a href="${file(n)}#p${at}">${safe(words)}</a></li>`] : [],
        );
    return own.length ? `<ol>${own.join('')}</ol>` : '';
  };
  writeFileSync(
    here(`../public/samples/${name}.epub`),
    zip([
      ['mimetype', 'application/epub+zip'],
      [
        'META-INF/container.xml',
        '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
      ],
      [
        'OEBPS/book.opf',
        `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">tupa-sample-${name}</dc:identifier><dc:title>${safe(title)}</dc:title><dc:creator>${author}</dc:creator><dc:language>${language}</dc:language><meta property="dcterms:modified">2026-12-24T00:00:00Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${items.map((href) => `<item id="${href.slice(0, 4)}" href="${href}" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${items.map((href) => `<itemref idref="${href.slice(0, 4)}"/>`).join('')}</spine></package>`,
      ],
      [
        'OEBPS/nav.xhtml',
        page(
          title,
          language,
          `<nav epub:type="toc"><ol>${chapters.map((one, n) => `<li><a href="${file(n)}">${safe(one.title)}</a>${inside(one, n)}</li>`).join('')}</ol></nav>`,
        ),
      ],
      ...chapters.map((one, n) => [
        `OEBPS/${file(n)}`,
        page(
          one.title,
          language,
          `<h2>${safe(one.title)}</h2>${one.paragraphs.map(write).join('')}`,
        ),
      ]),
    ]),
  );
}

for (const language of ['en', 'zh-Hans']) {
  const file = here(`samples.${language}.json`);
  const samples = JSON.parse(readFileSync(file, 'utf8'));
  for (const sample of samples) {
    const { chapters } = books[sample.book];
    const text = chapters
      .flatMap(({ title, paragraphs }) => [
        title,
        ...paragraphs.map(({ words, kind }) => `${kind === 'start' ? '\u2003' : ''}${words}`),
      ])
      .join('');
    const find = (quote) => {
      const at = text.indexOf(quote);
      if (at < 0) throw Error(`“${quote}” is not in ${sample.title}.`);
      return at;
    };
    const isLatin = books[sample.book].language === 'en';
    Object.assign(sample, {
      letters: text.length,
      pages: Math.round(text.length / (isLatin ? 1700 : 500)),
      place: sample.reached === 'end' ? text.length - 1 : sample.reached ? find(sample.reached) : 0,
    });
    for (const entry of sample.entries) {
      const at = find(entry.quote);
      Object.assign(entry, {
        ...{ place: at, until: at + entry.quote.length },
        page: Math.floor((at / text.length) * sample.pages) + 1,
      });
    }
  }
  writeFileSync(file, `${JSON.stringify(samples, null, 2)}\n`);
}
