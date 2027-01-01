import { describe, expect, it } from 'vite-plus/test';
import { deflateRawSync } from 'node:zlib';
import { openText, pagesOf } from '.';
import { chaptersOf, decodeText, factsOf } from './text';
import { openZip } from './zip';

const bytes = (value: string) => new Uint8Array(Buffer.from(value, 'base64'));
/** The same short story as old programs wrote it: “第一章 出发 … 第二章 归来 …”. */
const gb18030 = bytes(
  'tdrSu9XCILP2t6INCqGhoaHM7Lu5w7vT0MHBo6zL+77Ns/bDxcHLoaPV4srH0ru49rrcwOS1xNTnyc+jrL3Wyc/Du9PQyMuhow0KoaGhocv7z+ujrL3xzOy087jFu+HPwtGpoaMNCrXatv7VwiC56cC0DQqhoaGh0anNo7XEyrG68qOsy/u72LW9wcu80sDvoaMNCg==',
);
const big5 = bytes(
  'ssSkQLO5IKVYtW8NCqFAoUCk0cHZqFOms6tHoUGlTLROpViq+aRGoUOzb6xPpECt06vcp06quqatpFehQbXzpFeoU6azpEihQw0KoUChQKVMt1GhQaS1pNGkarent3ykVbO3oUMNCrLEpEezuSDCa6jTDQqhQKFAs7ewsaq6rsmt1KFBpUymXqjspEauYbjMoUMNCg==',
);
const titles = (text: string) => chaptersOf(text).map(({ title }) => title);
const filler = '他慢慢地走着，什么也没有说。\n'.repeat(12);

describe('how a text file is written', () => {
  it('reads old Chinese files that do not say what they are', () => {
    expect(titles(decodeText(gb18030))).toEqual(['第一章 出发', '第二章 归来']);
    expect(titles(decodeText(big5))).toEqual(['第一章 出發', '第二章 歸來']);
  });
  it('reads UTF-8 with one broken letter, UTF-16 and Western files', () => {
    const text = '第一章 出发\n天还没有亮。'.repeat(80);
    const broken = new TextEncoder().encode(text);
    broken[500] = 0xff;
    expect(decodeText(broken)).toContain('天还没有亮');
    expect(decodeText(new Uint8Array(Buffer.from(`\uFEFF${text}`, 'utf16le')))).toContain('第一章');
    expect(decodeText(new Uint8Array(Buffer.from('Le café était fermé.', 'latin1')))).toBe(
      'Le café était fermé.',
    );
  });
});

describe('chapters of a text file', () => {
  it('finds volumes, chapters and what stands around them', () => {
    const text = `书名\n第一卷 少年\n楔子\n${filler}第1章 陨落的天才\n${filler}第二章：客人\n${filler}第二卷 远行\n第三章\n${filler}后记\n${filler}`;
    expect(chaptersOf(text).map(({ title, depth }) => [title, depth])).toEqual([
      ['', 0],
      ['第一卷 少年', 0],
      ['楔子', 1],
      ['第1章 陨落的天才', 1],
      ['第二章：客人', 1],
      ['第二卷 远行', 0],
      ['第三章', 1],
      ['后记', 1],
    ]);
  });
  it('knows the two halves of an old title', () => {
    expect(
      titles(
        `第一回 甄士隐梦幻识通灵 贾雨村风尘怀闺秀\n${filler}第二回 贾夫人仙逝扬州城\n${filler}`,
      ),
    ).toEqual(['第一回 甄士隐梦幻识通灵 贾雨村风尘怀闺秀', '第二回 贾夫人仙逝扬州城']);
  });
  it('reads titles with stars, brackets and lines around them', () => {
    const given = [
      '【第一章】出发',
      '☆、第二章 客人',
      '===第三章 雨===',
      'VIP章节 第四章 夜',
      '第五章 大结局（求推荐票，求收藏！）',
    ];
    expect(titles(given.map((line) => `${line}\n${filler}`).join(''))).toEqual([
      '第一章 出发',
      '第二章 客人',
      '第三章 雨',
      '第四章 夜',
      '第五章 大结局（求推荐票，求收藏！）',
    ]);
    expect(
      titles(['（一）', '（二）', '（三）'].map((n) => `${n}\n${filler}`).join('')),
    ).toHaveLength(3);
  });
  it('makes paragraphs where a file has none', () => {
    const words = '他慢慢地走着，什么也没有说。'.repeat(20);
    const lost = `第1章 雪　　${`${words}　　`.repeat(20)}第2章 春　　${`${words}　　`.repeat(20)}`;
    expect(titles(lost)).toEqual(['第1章 雪', '第2章 春']);
    const [only] = chaptersOf(words.repeat(40));
    expect(only!.paragraphs.length).toBeGreaterThan(20);
    expect(only!.paragraphs.join('')).toBe(words.repeat(40));
  });
  it('leaves sentences in the story', () => {
    const text = `第一章 雪\n第一回见到他，是在冬天。\n第二天，他走了。\n序幕就这样拉开了。\n${filler}第二章 春\n${filler}`;
    expect(titles(text)).toEqual(['第一章 雪', '第二章 春']);
  });
  it('leaves out a list of contents and a title that is there twice', () => {
    const text = `目录\n第一章 雪\n第二章 春\n第三章 雨\n第一章 雪\n第一章 雪\n${filler}第二章 春\n${filler}第三章 雨\n${filler}`;
    expect(titles(text)).toEqual(['第一章 雪', '第二章 春', '第三章 雨']);
    expect(
      titles(`《雪夜》\n作者：林小满\n目录\n第一章 雪\n${filler}第二章 春\n${filler}`),
    ).toEqual(['第一章 雪', '第二章 春']);
    // What someone wrote before the first chapter is kept.
    expect(
      titles(`作者：林小满\n献给我的母亲。\n第一章 雪\n${filler}第二章 春\n${filler}`)[0],
    ).toBe('');
  });
  it('takes numbers for chapters only when they go on through the book', () => {
    expect(titles(`1. 雪\n${filler}2. 春\n${filler}3. 雨\n${filler}`)).toEqual([
      '1. 雪',
      '2. 春',
      '3. 雨',
    ]);
    expect(titles(`他买了：\n1. 米\n2. 盐\n3. 茶\n${filler}`)).toEqual(['']);
  });
  it('joins the broken lines of an English file', () => {
    const line =
      'Alice was beginning to get very tired of sitting by her sister\non the bank, and of having nothing to do.\n\n';
    const parts = chaptersOf(
      `ALICE\n\n${'CHAPTER I\n\nDown the Rabbit-Hole\n\n'}${line.repeat(12)}CHAPTER II\n\nThe Pool of Tears\n\n${line.repeat(12)}`,
    );
    expect(parts.map(({ title }) => title)).toEqual([
      '',
      'CHAPTER I. Down the Rabbit-Hole',
      'CHAPTER II. The Pool of Tears',
    ]);
    expect(parts[1]!.paragraphs[0]).toBe(
      'Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do.',
    );
  });
  it('lets a chapter begin where the words before it end', () => {
    const book = openText(`第一章 雪\n${filler.repeat(400)}第二章 春\n${filler}`, '雪.txt');
    expect(book.chapters.map(({ title }) => title)).toEqual(['第一章 雪', '第二章 春']);
    expect(book.sections.length).toBeGreaterThan(2);
    for (const { start, letters, text } of book.sections) {
      expect(text()).toHaveLength(letters);
      if (text().startsWith('第二章')) expect(book.chapters[1]!.at).toBe(start);
    }
    expect(book.letters).toBe(book.sections.at(-1)!.start + book.sections.at(-1)!.letters);
    expect(pagesOf(book)).toBe(Math.round(book.letters / 500));
  });
});

it.each([
  ['《边城》作者：沈从文（精校版）.txt', '边城', '沈从文'],
  ['边城 作者：沈从文.txt', '边城', '沈从文'],
  ['边城 - 沈从文.txt', '边城', '沈从文'],
  ['边城.txt', '边城', ''],
  ['The_Time_Machine - H. G. Wells.txt', 'The Time Machine', 'H. G. Wells'],
])('reads what a book is called from %s', (name, title, author) => {
  expect(factsOf(name)).toEqual({ title, author });
});

it('unpacks a file only as far as it may grow', async () => {
  const pack = (body: Buffer, claimed = body.length) => {
    const packed = deflateRawSync(body);
    const name = Buffer.from('a.txt');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(claimed, 24);
    entry.writeUInt16LE(name.length, 28);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50);
    end.writeUInt16LE(1, 10);
    end.writeUInt32LE(30 + name.length + packed.length, 16);
    return openZip(new Uint8Array(Buffer.concat([local, name, packed, entry, name, end])));
  };
  expect(new TextDecoder().decode(await pack(Buffer.from('雪')).read('a.txt'))).toBe('雪');
  await expect(pack(Buffer.alloc(70 * 1024 * 1024), 10).read('a.txt')).rejects.toThrow('too_large');
  expect(() => openZip(new Uint8Array(100))).toThrow('not_a_zip');
});
