/** A chapter of a plain text file. */
export interface Part {
  /** Empty for the words before the first chapter, and for a file without any. */
  title: string;
  /** 0 for a volume, or for a chapter where there are no volumes. */
  depth: number;
  paragraphs: string[];
}

const common =
  /[的一是不了在人有我他她它这這个個们們中来來上大为為和国國地到说說时時要就出会會也你对對生能子]/g;
const count = (text: string, sign: RegExp) => text.match(sign)?.length ?? 0;

/**
 * Finds out how a text file is written. Old Chinese files are rarely in UTF-8 and never say what
 * they are, so the way that gives the most everyday words wins.
 */
export function decodeText(bytes: Uint8Array): string {
  const read = (label: string, of = bytes) => new TextDecoder(label).decode(of);
  const [a, b] = bytes;
  if (a === 0xff && b === 0xfe) return read('utf-16le');
  if (a === 0xfe && b === 0xff) return read('utf-16be');
  const probe = bytes.subarray(0, 200_000);
  const zeros = [0, 0];
  probe.forEach((byte, at) => byte === 0 && zeros[at % 2]!++);
  if (zeros[0]! + zeros[1]! > probe.length / 50)
    return read(zeros[1]! > zeros[0]! ? 'utf-16le' : 'utf-16be');
  const broken = (text: string) => count(text, /\uFFFD/g);
  const modern = read('utf-8', probe);
  // One broken letter does not make it another way of writing.
  if (broken(modern) * 50 <= count(modern, /[^\0-\x7f]/g)) return read('utf-8');
  const score = (label: string) => {
    const text = read(label, probe);
    // Signs that nobody uses come from pairs that were read the wrong way.
    return count(text, common) - 8 * (broken(text) + count(text, /[\uE000-\uF8FF]/g));
  };
  const [label, best] = ['gb18030', 'big5', 'shift_jis', 'euc-kr']
    .map((label) => {
      const kana = /^(shift|euc)/.test(label)
        ? count(read(label, probe), /[\u3041-\u30f6\uac00-\ud7a3]/g) / 2
        : 0;
      return [label, score(label) + kana] as const;
    })
    .reduce((one, other) => (other[1] > one[1] ? other : one));
  return read(best > 0 ? label : 'windows-1252');
}

const digits = '[0-9０-９零〇○一二两兩三四五六七八九十百千万]';
const volume = new RegExp(
  `^第\\s*${digits}{1,9}\\s*[卷部集篇]|^卷\\s*${digits}{1,5}(?!\\S*[，。])`,
);
const chapter = new RegExp(`^(?:正文\\s*)?第\\s*${digits}{1,9}\\s*[章节節回折幕话話]`);
const alone =
  /^(?:序|序言|序章|序幕|自序|楔子|引子|引言|前言|导言|導言|正文|尾声|尾聲|后记|後記|终章|終章|跋|附录|附錄|番外[^。！？]{0,30}|完本感言)(?:[\s:：].{0,40})?$/;
const number =
  '(?:[ivxlcdm]+|\\d+|(?:the\\s+)?(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty(?:-\\w+)?|first|second|third|last))';
const western = new RegExp(
  `^(?:(?:chapter|chapitre|kapitel|cap[ií]tulo)\\s+${number}(?:\\s*[.:—–-].{0,80}|\\s+.{0,80})?|prologue|epilogue|preface|introduction|foreword|afterword)\\.?$`,
  'i',
);
const westernVolume = new RegExp(`^(?:part|book|volume)\\s+${number}(?:\\s*[.:—–-].{0,60})?$`, 'i');
const ending = /[。！？…”」』.!?;；,，、"]$/;

/** Stars, lines and brackets around a title, and what a shop wrote before it. */
const undecorated = (line: string) =>
  line
    .replace(/^[^\p{L}\p{N}（(《“"‘']+/u, '')
    .replace(/^(?:VIP|公众|公眾)\s*[章卷][节節]\s*/i, '')
    .replace(/[\s=＝\-—*＊~～☆★#|]+$/, '')
    .replace(/^([^【】[\]]{2,12})[】\]]\s*/, '$1 ')
    .trim();
/** 0 for a volume, 1 for a chapter, or nothing for a line that is part of the story. */
export function headingOf(given: string): number | undefined {
  if (!given || given.length > 80) return undefined;
  const line = undecorated(given);
  if (!line || line.length > 60) return undefined;
  if (alone.test(line)) return 1;
  for (const [sign, depth] of [
    [volume, 0],
    [chapter, 1],
  ] as const) {
    const [start] = sign.exec(line) ?? [];
    if (!start) continue;
    const rest = line.slice(start.length);
    // “第一回见到他，是在冬天。” is a sentence. “第一回 甄士隐梦幻识通灵” is a title.
    if (!rest || /^[\s:：、.．·\-—《【（(]/.test(rest))
      return /[。；，]$/.test(rest) ? undefined : depth;
    if (rest.length <= 24 && !/[，。；、,]/.test(rest) && !ending.test(rest)) return depth;
    // Titles of old novels come in two halves.
    if (rest.length <= 24 && /^[^，。；、,]{4,11}[，,][^，。；、,]{4,11}$/.test(rest)) return depth;
    return undefined;
  }
  if (westernVolume.test(line)) return 0;
  if (western.test(line)) return 1;
  return undefined;
}

/** Chapters that are only numbered: “1. The Beginning”, “001 出发” or “一、少年”. */
function numbered(lines: readonly string[]): Set<number> {
  const signs = [
    /^[（(【]?\s*(\d{1,4})\s*[）)】]?\s*[.、．:：]?\s*(?!\d).{0,40}$/,
    /^[（(【]?\s*([一二三四五六七八九十百]{1,5})\s*[）)】]?\s*[、．.]?\s*.{0,30}$/,
  ];
  let best = new Set<number>();
  for (const [kind, sign] of signs.entries()) {
    const found = new Set<number>();
    let next = 1;
    lines.forEach((line, at) => {
      if (line.length > 45 || ending.test(line)) return;
      const [, value] = sign.exec(line) ?? [];
      if (!value) return;
      const is = kind ? chineseNumber(value) : Number(value);
      if (is !== next) return;
      found.add(at);
      next++;
    });
    if (found.size > best.size) best = found;
  }
  // Two numbers in a row are a list. A book has a few pages between them.
  return best.size >= 3 && lines.length / best.size > 8 ? best : new Set();
}
function chineseNumber(value: string) {
  const ones = '零一二三四五六七八九';
  let total = 0;
  let last = 0;
  for (const sign of value)
    if (sign === '百') [total, last] = [total + (last || 1) * 100, 0];
    else if (sign === '十') [total, last] = [total + (last || 1) * 10, 0];
    else last = ones.indexOf(sign);
  return total + last;
}

const titleOf = (line: string) => (undecorated(line) || line).replace(/\s+/g, ' ');
const isChinese = (text: string) => /[\u3040-\u9fff]/.test(text);

/** Joins lines that were broken to fit a screen of 80 letters. */
function paragraphsOf(raw: readonly string[]): string[] {
  const lines = raw.map((line) => line.trimEnd());
  const full = lines.filter((line) => line.trim());
  const open = full.filter((line) => !ending.test(line) && line.trim().length > 20).length;
  const isWrapped = full.length > 20 && open > full.length * 0.4;
  if (!isWrapped) return full.map((line) => line.trim());
  const found: string[] = [];
  let isNew = true;
  for (const line of lines) {
    const words = line.trim();
    if (!words) {
      isNew = true;
      continue;
    }
    if (isNew || /^(?:\u3000{2}| {2,}|\t)/.test(line) || headingOf(words) !== undefined)
      found.push(words);
    else {
      const last = found.at(-1)!;
      found[found.length - 1] = isChinese(last.at(-1)! + words[0]!)
        ? last + words
        : last.endsWith('-') && !last.endsWith('--')
          ? last + words
          : `${last} ${words}`;
    }
    // A title never goes on in the next line.
    isNew = headingOf(words) !== undefined;
  }
  return found;
}

/** Finds the chapters. A list of contents at the start is left out, because the app makes its own. */
const isSame = (one: string, other: string) =>
  one.trim().toLowerCase() === other.trim().toLowerCase();
/** What stands on the cover already, or belonged to the list of chapters that was left out. */
const isLabel = (line: string) =>
  /^(?:《[^》]+》|目\s*[录錄次]|(?:table of )?contents|(?:书名|書名|作者|著者|title|author)\s*[:：].{0,80})$/i.test(
    line.trim(),
  );

/** Some files have no line breaks at all, or lost them on the way. */
const endless = 3000;
function cut(line: string): string[] {
  if (line.length < endless) return [line];
  const parts = line.split(/[\u3000\t]{2,}| {4,}/);
  if (parts.length > 1) return parts.flatMap(cut);
  const found: string[] = [];
  let own = '';
  for (const [sentence] of line.matchAll(/[^。！？!?.]*(?:[。！？!?.]+[”’」』"')）]*\s*|$)/g)) {
    own += sentence;
    if (own.length < 240) continue;
    found.push(own);
    own = '';
  }
  if (own) found.push(own);
  // Without a single full stop there is nothing to go by.
  return found.flatMap((part) =>
    part.length < endless ? [part] : (part.match(/[^]{1,400}/gu) ?? []),
  );
}

export function chaptersOf(text: string, book = ''): Part[] {
  const lines = paragraphsOf(
    text
      .replace(/^\uFEFF/, '')
      .split(/\r\n|\n|\r|\u2028|\u2029/)
      .flatMap(cut),
  );
  const depths = lines.map(headingOf);
  if (depths.filter((depth) => depth === 1).length < 2 && !depths.some((depth) => depth === 0))
    for (const at of numbered(lines)) depths[at] = 1;
  const parts: Part[] = [{ title: '', depth: 0, paragraphs: [] }];
  lines.forEach((line, at) => {
    const depth = depths[at];
    if (depth === undefined) parts.at(-1)!.paragraphs.push(line);
    else parts.push({ title: titleOf(line), depth, paragraphs: [] });
  });
  const lastPlace = new Map(parts.map(({ title }, at) => [title, at]));
  const kept = parts.filter(
    ({ title, paragraphs }, at) =>
      paragraphs.length > 0 ||
      // A volume has its words in its chapters. An empty title that comes again was the contents.
      (title && lastPlace.get(title) === at),
  );
  for (const part of kept) {
    // “CHAPTER I” has its name in the next line.
    const [first] = part.paragraphs;
    if (
      /^\w+\s+(?:[ivxlcdm]+|\d+)\.?$/i.test(part.title) &&
      first &&
      first.length < 60 &&
      part.paragraphs.length > 1 &&
      !/[.,;:]$/.test(first)
    ) {
      part.title = `${part.title.replace(/\.$/, '')}. ${first}`;
      part.paragraphs.shift();
    }
  }
  const [front] = kept;
  if (
    kept.length > 1 &&
    front &&
    !front.title &&
    front.paragraphs.every((line) => isLabel(line) || isSame(line, book))
  )
    kept.shift();
  const hasVolumes = kept.some(({ depth, title }) => title && depth === 0);
  return kept.map((part) => ({ ...part, depth: hasVolumes ? part.depth : 0 }));
}

/** “《边城》作者：沈从文（精校版）.txt” says what the book is called, and who wrote it. */
export function factsOf(name: string, text = '') {
  const bare = name
    .replace(/\.(?:txt|epub)$/i, '')
    .replaceAll('_', ' ')
    .replace(
      /[[(（【][^\])）】]*(?:精校|校对|校對|全本|全集|完结|完結|完本|无删|無刪|txt|epub|下载|下載|www)[^\])）】]*[\])）】]/gi,
      '',
    )
    .trim();
  const head = text.slice(0, 1500);
  const titled =
    /《([^》]{1,80})》/.exec(bare)?.[1] ?? /^\s*书名[:：]\s*(.{1,80}?)\s*$/m.exec(head)?.[1];
  const named =
    /(?:作者|著者)\s*[:：]?\s*([^\s\-—_()（）【】]{1,30})/.exec(bare)?.[1] ??
    /^\s*(?:作者|著者)\s*[:：]\s*(.{1,40}?)\s*$/m.exec(head)?.[1] ??
    /^\s*(?:author:|by)\s+(.{2,60}?)\s*$/im.exec(head)?.[1];
  const cut = bare.replace(/\s*(?:作者|著者)\s*[:：]?.*$/, '').trim();
  const [first, second] = cut.split(/\s+[-—–]\s+|\s*——\s*/);
  return {
    title: (titled ?? first ?? '').trim() || bare || name,
    author: (named ?? (titled ? '' : second) ?? '').trim(),
  };
}
