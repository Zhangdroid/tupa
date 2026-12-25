import words from '../../shared/words.json';
import type { StopKind } from './model';
import { fractionDigits, parseAmount } from './money';
import { addDays } from './time';

// One line that a person wrote or said becomes a filled form. It runs on the device, so nothing is
// sent anywhere. `shared/Core/Sentence.swift` does the same, and both run
// `shared/Tests/sentences.json`.

export interface Price {
  minor: number;
  currency: string;
}
export interface StopDraft {
  title: string;
  kind: StopKind;
  /** Missing when no day was named. */
  day?: string;
  time?: string;
  endTime?: string;
  nights?: number;
  place?: string;
  number?: string;
  /** The number of the booking. */
  code?: string;
  price?: Price;
  people?: string[];
  status?: 'booked' | 'maybe';
}
export interface ExpenseDraft {
  title: string;
  price: Price;
  day?: string;
  payer?: string;
  sharedBy?: string[];
}
export type Draft =
  | ({ form: 'stop' } & StopDraft)
  | ({ form: 'expense' } & ExpenseDraft)
  /** Something to do without a day. */
  | ({ form: 'idea' } & StopDraft)
  /** Something for the list, such as what to buy. */
  | { form: 'task'; title: string };

export interface SentenceContext {
  today: string;
  /** The first and last day of the trip, when it has dates. */
  startDay?: string | undefined;
  endDay?: string | undefined;
  currency: string;
  /** The person who uses the app comes first. */
  people: readonly { id: string; name: string }[];
  /** Whether 4/5 is the fifth of April. */
  monthFirst: boolean;
  /** What time it is there, where no day means today. At one in the afternoon 凌晨1点 is still to come. */
  clock?: string;
  /** Someone said already that this is an expense, so a number needs no currency to be its price. */
  spends?: boolean;
}

/** Stands where something was understood and taken out. */
const GAP = '\u0001';
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const latin = /[\p{Script=Latin}\p{N}]/u;
/**
 * Any of these words. A word in Latin letters stands alone, others can touch their neighbors. The
 * browser needs a millisecond for each class of all letters, so they appear once and not per word.
 */
function anyOf(list: readonly string[]) {
  const sorted = [...list].sort((a, b) => b.length - a.length);
  const own = sorted.filter((word) => latin.test(word[0]!)).map(escape);
  const others = sorted.filter((word) => !latin.test(word[0]!)).map(escape);
  const starts = [
    ...(own.length ? [`(?<!\\p{L})(?:${own.join('|')})`] : []),
    ...(others.length ? [`(?:${others.join('|')})`] : []),
  ];
  return `(?:(?:${starts.join('|')})(?:(?<!${latin.source})|(?!\\p{L})))`;
}
const find = (list: readonly string[]) => new RegExp(anyOf(list), 'iu');

const han = '〇一二两兩三四五六七八九十';
/** 7, 七 or 二十三, also `three`. */
function count(text: string): number | undefined {
  if (/^\d+$/.test(text)) return Number(text);
  const named = (words.numbers as Record<string, number>)[text.toLowerCase()];
  if (named !== undefined) return named;
  const digit = (one: string) => {
    const at = '〇一二三四五六七八九'.indexOf(one.replace(/[两兩]/, '二'));
    return at < 0 ? undefined : at;
  };
  const [tens, ones, more] = text.split('十');
  if (tens === undefined || more !== undefined) return undefined;
  if (ones === undefined) return digit(tens);
  return (tens ? (digit(tens) ?? 0) : 1) * 10 + (ones ? (digit(ones) ?? 0) : 0);
}

const cjkAmount = '〇零一二两兩三四五六七八九十百千万萬';
/** 八十五, 二百一十六 or 一百五, which is 150. */
function amountOf(text: string): number {
  let [total, digit, unit] = [0, 0, 1];
  for (const one of text) {
    const next = { 十: 10, 百: 100, 千: 1000, 万: 10_000, 萬: 10_000 }[one];
    if (next && next >= 10_000) [total, digit, unit] = [(total + digit || 1) * next, 0, next];
    else if (next) [total, digit, unit] = [total + (digit || 1) * next, 0, next];
    else {
      digit = '零一二三四五六七八九'.indexOf(one.replace(/[两兩]/, '二').replace('〇', '零'));
      if (!digit) unit = 1;
    }
  }
  return total + (unit >= 100 ? (digit * unit) / 10 : digit);
}
/** Amounts that were spoken become digits: 三十二块五, eighty five dollars. */
function writeAmounts(line: string): string {
  const names = Object.values(words.currencies).flat();
  const others = names.filter((name) => !latin.test(name.at(-1)!) && /\p{L}$/u.test(name));
  const tens = anyOf([...Object.keys(words.spoken), 'hundred', 'thousand', 'and', 'a']);
  return line
    .replace(
      new RegExp(
        `(?<![\\d.,])([${cjkAmount}]{1,9})\\s*(${anyOf(others)})(?:(半|[一二三四五六七八九])[毛角]?(?!\\p{Script=Han}))?`,
        'gu',
      ),
      (all: string, number: string, name: string, tenth: string | undefined, at: number) => {
        const value = amountOf(number);
        // 一块 also means together, and 三块 counts pieces.
        const pieces = /^[块塊]$/.test(name) && value < 10 && !tenth;
        if (!value || (pieces && /^\p{Script=Han}/u.test(line.slice(at + all.length)))) return all;
        return `${value}${tenth ? `.${tenth === '半' ? 5 : count(tenth)}` : ''}${name}`;
      },
    )
    .replace(
      new RegExp(
        `(${anyOf([...words.paid, ...words.total])})\\s*([${cjkAmount}]{2,9})(?=$|[\\s，。,.])`,
        'giu',
      ),
      (_, before: string, number: string) => `${before}${amountOf(number)}`,
    )
    .replace(
      new RegExp(
        `((?:${tens}[\\s-]+)+)(${anyOf(names.filter((name) => /^[a-z]{3,}$/.test(name) && name !== 'won'))})`,
        'giu',
      ),
      (all: string, number: string, name: string) => {
        let [total, value] = [0, 0];
        for (const word of number.toLowerCase().split(/[\s-]+/)) {
          if (word === 'hundred') value = (value || 1) * 100;
          else if (word === 'thousand') [total, value] = [total + (value || 1) * 1000, 0];
          else value += (words.spoken as Record<string, number>)[word] ?? 0;
        }
        return total + value ? `${total + value} ${name}` : all;
      },
    );
}

/** "27-30 Dec" says the month once. Each day gets it, so that both can be read. */
function writeDates(line: string): string {
  const month = `(${words.months.map((names) => anyOf(names)).join('|')})\\.?`;
  const date = '(\\d{1,2}(?:st|nd|rd|th|\\.)?)';
  const digits = `([${han}\\d]{1,3})`;
  return line
    .replace(
      new RegExp(`(?<![\\d:./-])${date}${to}${date}\\s+(?:of\\s+|de\\s+)?${month}`, 'giu'),
      '$1 $3 - $2 $3',
    )
    .replace(
      new RegExp(`${month}\\s+${date}${to}${date}(?![\\d:]|\\s*[ap]\\.?m|\\s+${month})`, 'giu'),
      '$1 $2 - $1 $3',
    )
    .replace(
      new RegExp(
        `(${digits}\\s*月\\s*)?(?<!第|\\d)${digits}${to}${digits}\\s*([日号號])(?!元|円)`,
        'gu',
      ),
      (_, month: string | undefined, _month, first: string, last: string, day: string) =>
        `${month ?? ''}${first}${day} - ${month ?? ''}${last}${day}`,
    );
}

const pad = (value: number) => String(value).padStart(2, '0');
const isDay = (day: string) =>
  !Number.isNaN(Date.parse(day)) && new Date(day).toISOString().startsWith(day);

class Reader {
  constructor(public rest: string) {}
  /** Takes the first match out, if `use` can make sense of it. */
  take<T>(pattern: RegExp, use: (groups: (string | undefined)[]) => T | undefined): T | undefined {
    for (const match of this.rest.matchAll(new RegExp(pattern.source, 'giu'))) {
      const value = use([...match]);
      if (value === undefined) continue;
      this.rest =
        this.rest.slice(0, match.index) + GAP + this.rest.slice(match.index + match[0].length);
      return value;
    }
    return undefined;
  }
  has = (list: readonly string[]) => find(list).test(this.rest);
}

/** The date of a day and month nearest to the trip, or the next one. */
function dated(month: number, date: number, { today, startDay }: SentenceContext) {
  const from = startDay && startDay > today ? startDay : (startDay ?? today);
  const year = Number(from.slice(0, 4));
  return [year, year + 1]
    .map((one) => `${one}-${pad(month)}-${pad(date)}`)
    .filter(isDay)
    .find((day) => day >= addDays(from, -31));
}
/** A day of the trip that fits, or else the next one from today. */
function nextDay(context: SentenceContext, fits: (day: string) => boolean) {
  const { today, startDay, endDay = startDay } = context;
  const from = startDay && startDay > today ? startDay : today;
  for (let day = from, i = 0; i < 366; day = addDays(day, 1), i++) if (fits(day)) return day;
  // The trip is on, and the day is over.
  if (startDay && endDay)
    for (let day = startDay; day <= endDay; day = addDays(day, 1)) if (fits(day)) return day;
  return undefined;
}

/** The second day, our last evening, the day we arrive. */
function readTripDay(reader: Reader, { startDay, endDay = startDay }: SentenceContext) {
  const nth = (count: number | undefined) =>
    count === 0 ? endDay : count && startDay ? addDays(startDay, count - 1) : undefined;
  const trip =
    '(?:\\s+(?:of|der|du|del)\\s+(?:(?:the|our|my|this)\\s+)?(?:trip|vacation|holiday|reise|voyage|viaje))?';
  const names = '(?<!\\p{L})(?:day|tag|jour|día|날)';
  const part = '(?:morning|afternoon|evening|night|abend|morgen|soir|matin|noche|tarde)(?!\\p{L})';
  return (
    reader.take(
      new RegExp(
        `(?<!\\p{L})(?:(?:on|am)\\s+)?((?:the|our|my|le|el)\\s+)?(${anyOf(Object.keys(words.ordinals))})\\s+(?:(${names})(?!\\p{L})${trip}|(?=${part}))`,
      ),
      ([all, whose, name, day]) => {
        const value = (words.ordinals as Record<string, number>)[name!.toLowerCase()];
        // "Last night" is over.
        return value || day || whose || /^am\s/i.test(all!) ? nth(value) : undefined;
      },
    ) ??
    reader.take(
      new RegExp(
        `${names}\\s*(\\d{1,2}(?![\\d:])|${anyOf(Object.keys(words.numbers))})${trip}|(?:[这這]次)?(?:(?:旅行|旅程|行程)[中的]*)?第\\s*([${han}\\d]{1,3})\\s*[天日]|([${han}\\d]{1,3})日目|(\\d{1,2})일차`,
      ),
      ([, a, b, c, d]) => nth(count((a ?? b ?? c ?? d)!) || undefined),
    ) ??
    reader.take(find(words.firstDay), () => startDay) ??
    reader.take(find(words.lastDay), () => endDay)
  );
}

/** Christmas Eve. "Christmas dinner" keeps its name, and a Christmas market can be any day. */
function readHoliday(reader: Reader, context: SentenceContext) {
  const all = Object.entries(words.holidays);
  const name = `(${anyOf(all.flatMap(([, names]) => names))})(?!\\s*${anyOf(words.notHoliday)})`;
  const read = (text: string) => {
    const [date] = all.find(([, names]) => names.includes(text.toLowerCase()))!;
    const day = dated(Number(date.slice(0, 2)), Number(date.slice(3)), context);
    return day ? { day, night: text.includes('夜') } : undefined;
  };
  return (
    reader.take(
      new RegExp(`(?<!\\p{L})(?:on|an|at|zu|à|en|for)\\s+${name}|${name}(?=\\s*(?:$|[${GAP},.;]))`),
      ([, a, b]) => read((a ?? b)!),
    ) ??
    reader.take(new RegExp(name), ([, text]) => (latin.test(text!) ? undefined : read(text!))) ??
    [...reader.rest.matchAll(new RegExp(name, 'giu'))].map((found) => read(found[1]!))[0]
  );
}

/** "From the 24th to the 28th" and "Saturday and Sunday night" say how many nights. */
function readNights(reader: Reader, context: SentenceContext, day: string) {
  const found = new RegExp(`${GAP}(?:\\s*(${anyOf(words.and)})\\s*|${to})`, 'iu').exec(reader.rest);
  if (!found) return undefined;
  const after = new Reader(
    reader.rest.slice(found.index + found[0].length).replace(/^the\s+/i, ''),
  );
  const end = readDay(after, context);
  if (!end || end <= day || !after.rest.startsWith(GAP)) return undefined;
  const nights = Math.round((Date.parse(end) - Date.parse(day)) / 86_400_000);
  const both = new RegExp(`^${GAP}\\s*${anyOf([...words.nights, ...words.evening])}`, 'iu');
  if (found[1] && !both.test(after.rest)) return undefined;
  reader.rest = reader.rest.slice(0, found.index) + after.rest.replace(found[1] ? both : GAP, GAP);
  return found[1] ? nights + 1 : nights;
}

/** "Sat 8pm" and "Fri dinner". The sun can shine on any day, so it needs a word beside it. */
function readShortDay(reader: Reader, context: SentenceContext) {
  const any = anyOf(words.shortDays.flat());
  const clear = anyOf(words.shortDays.slice(2).flat());
  return reader.take(
    new RegExp(
      `(?<!\\p{L})(?:on|this|next)\\s+(${any})\\.?|(?<!(?:the|my)\\s)(${any})\\.?(?=\\s*(?:at\\s+)?${GAP})|^(${clear})\\.?(?=\\s)|(${clear})(?=\\s*(?:$|[,.;]))`,
    ),
    ([, a, b, c, d]) => {
      const name = (a ?? b ?? c ?? d)!;
      const weekday = words.shortDays.findIndex((names) => find(names).test(name));
      return nextDay(context, (day) => new Date(day).getUTCDay() === weekday);
    },
  );
}

/** In two days, 三天后, in six weeks */
function readSoon(reader: Reader, { today }: SentenceContext) {
  const many = `(${anyOf(Object.keys(words.numbers))}|[${han}\\d]{1,3})`;
  const all = [
    ...words.soon.map((said) => [said, 1] as const),
    ...words.soonWeeks.map((said) => [said, 7] as const),
  ];
  for (const [said, unit] of all) {
    const [before, after] = said.split('#').map(escape) as [string, string];
    const day = reader.take(
      new RegExp(`${before && `(?<!\\p{L})${before}`}${many}\\s*${after}(?!\\p{Script=Latin})`),
      ([, text]) => {
        const days = (count(text!) ?? 0) * unit;
        return days && days < (unit > 1 ? 57 : 32) ? addDays(today, days) : undefined;
      },
    );
    if (day) return day;
  }
  return undefined;
}

/** How many nights lie before the day of leaving. "Friday to Monday" goes into the next week. */
function nightsTo(day: string, end: string | undefined) {
  if (!end) return undefined;
  const nights = Math.round((Date.parse(end) - Date.parse(day)) / 86_400_000);
  return nights > 0 ? nights : nights > -7 && nights < 0 ? nights + 7 : undefined;
}

function readDay(reader: Reader, context: SentenceContext): string | undefined {
  const { today } = context;
  const month = `(${words.months.map((names) => anyOf(names)).join('|')})\\.?`;
  const monthOf = (text: string) => words.months.findIndex((names) => find(names).test(text)) + 1;
  const ending = '(?:st|nd|rd|th|\\.|er)?';
  return (
    reader.take(/(\d{4})-(\d{1,2})-(\d{1,2})/, ([, y, m, d]) => {
      const day = `${y}-${pad(Number(m))}-${pad(Number(d))}`;
      return isDay(day) ? day : undefined;
    }) ??
    reader.take(
      new RegExp(`([${han}\\d]{1,3})\\s*[月월]\\s*([${han}\\d]{1,3})\\s*[日号號일]?`),
      ([, m, d]) => dated(count(m!) ?? 0, count(d!) ?? 0, context),
    ) ??
    reader.take(new RegExp(`${month}\\s+(\\d{1,2})${ending}(?![\\d:])`), ([, m, d]) =>
      dated(monthOf(m!), Number(d), context),
    ) ??
    reader.take(new RegExp(`(\\d{1,2})${ending}\\s+(?:of\\s+|de\\s+)?${month}`), ([, d, m]) =>
      dated(monthOf(m!), Number(d), context),
    ) ??
    reader.take(/(?<![\d/])(\d{1,2})\/(\d{1,2})(?![\d/])/, ([, a, b]) => {
      const [m, d] = context.monthFirst ? [a, b] : [b, a];
      // There is no month 29.
      return dated(Number(m), Number(d), context) ?? dated(Number(d), Number(m), context);
    }) ??
    reader.take(find(words.dayAfter), () => addDays(today, 2)) ??
    reader.take(find(words.tomorrow), () => addDays(today, 1)) ??
    reader.take(find(words.today), () => today) ??
    reader.take(find(words.yesterday), () => addDays(today, -1)) ??
    reader.take(
      new RegExp(
        `(?:(?<!\\p{L})(?:this|next)\\s+|这|這|下)?(${words.weekdays.map(anyOf).join('|')})`,
      ),
      ([, name]) => {
        const weekday = words.weekdays.findIndex((names) => find(names).test(name!));
        return nextDay(context, (day) => new Date(day).getUTCDay() === weekday);
      },
    ) ??
    readShortDay(reader, context) ??
    readSoon(reader, context) ??
    reader.take(
      new RegExp(
        `([${han}\\d]{1,3})\\s*[日号號](?!元|円)|(?:(?<!\\p{L})the\\s+)?(\\d{1,2})(?:st|nd|rd|th)(?!\\p{L})`,
      ),
      ([, a, b]) => {
        const date = count((a ?? b)!);
        return date && date <= 31
          ? nextDay(context, (day) => Number(day.slice(8)) === date)
          : undefined;
      },
    )
  );
}

type Part = 'morning' | 'afternoon' | 'evening' | undefined;
const to = '\\s*(?:-|–|—|~|～|to|until|till|到|至|から|bis|à|a|부터)\\s*';

/** An end before the start is meant after noon, if that comes later. */
function afterNoon(start: string, end: string) {
  const later = `${Number(end.slice(0, 2)) + 12}${end.slice(2)}`;
  return end < start && end < '12' && later > start ? later : end;
}

function readTime(reader: Reader, late: boolean, early: boolean) {
  // "tonight" says the part of the day, and its day was not read yet.
  const part: Part = (['morning', 'afternoon', 'evening'] as const).find((name) =>
    reader.has(name === 'evening' ? [...words.evening, ...words.tonight] : words[name]),
  );
  const midday = reader.has(words.midday);
  const written = /(?<!\d)0\d[:：]/.test(reader.rest);
  const at = (hours: number | undefined, minutes = 0, half?: string): string | undefined => {
    if (hours === undefined || hours > 24 || minutes > 59) return undefined;
    let hour = hours === 24 ? 0 : hours;
    const mark = half?.[0]?.toLowerCase();
    if (mark === 'p' && hour < 12) hour += 12;
    if (mark === 'a' && hour === 12) hour = 0;
    if (!mark && hour < 12) {
      if (part === 'afternoon' || part === 'evening') hour += 12;
      // Nobody has dinner at seven in the morning.
      else if (!part && late && hour) hour += 12;
      // Few plans begin before six in the morning, except for a flight or a train.
      else if (!part && !written && hour && hour < 6 && (midday || !early)) hour += 12;
    }
    return `${pad(hour)}:${pad(minutes)}`;
  };
  const mark = '(a\\.?m\\.?|p\\.?m\\.?)';
  const half = `${mark}(?!\\p{L})`;
  const clock = '(\\d{1,2})[:：](\\d{2})';
  const range =
    reader.take(
      new RegExp(`(?<!\\d)${clock}\\s*${mark}?${to}${clock}(?:\\s*${half})?`),
      ([, h, m, x, i, n, y]) => {
        const [start, end] = [at(Number(h), Number(m), x ?? y), at(Number(i), Number(n), y)];
        return start && end ? { time: start, endTime: end } : undefined;
      },
    ) ??
    reader.take(new RegExp(`(?<!\\d)(\\d{1,2})${to}(\\d{1,2})\\s*${half}`), ([, h, i, y]) => {
      // From 11 to 1 PM begins before noon.
      const morning = Number(h) > Number(i) && Number(h) !== 12;
      const [start, end] = [at(Number(h), 0, morning ? 'a' : y), at(Number(i), 0, y)];
      return start && end ? { time: start, endTime: end } : undefined;
    });
  const hour = `(\\d{1,2}|${anyOf(Object.keys(words.numbers))})`;
  // What may follow an hour in words. "Dinner at Four Seasons" names no time.
  const after = `(?=\\s*(?:$|[${GAP},.;]|${anyOf([
    ...['on', 'for', 'am', 'le', 'el', 'al'],
    ...[words.today, words.tomorrow, words.dayAfter, words.tonight, words.with].flat(),
    ...[words.morning, words.afternoon, words.evening, ...words.weekdays].flat(),
  ])}))`;
  /** Minutes before or after a full hour. */
  const around = (hours: string, minutes: number, half?: string) => {
    const total = count(hours)! * 60 + minutes;
    return at(Math.floor(total / 60) || 12, ((total % 60) + 60) % 60, half);
  };
  const single = () =>
    // Half past seven, viertel nach acht
    reader.take(
      new RegExp(`${anyOf(Object.keys(words.minutes))}\\s+${hour}(?:\\s*${half})?`),
      ([all, h, x]) => {
        const name = Object.keys(words.minutes).find((one) => all!.toLowerCase().startsWith(one));
        return around(h!, (words.minutes as Record<string, number>)[name!]!, x);
      },
    ) ??
    // Sept heures et demie, las siete y media
    reader.take(
      new RegExp(
        `(?:${hour}\\s*heures?|(?<!\\p{L})(?:a\\s+las?|las)\\s+${hour})(?:\\s+(et demie|y media)|\\s+(et quart|y cuarto)|\\s+(moins le quart|menos cuarto)|\\s*(\\d{2})(?!\\d))?${after}`,
      ),
      ([, french, spanish, past, quarter, to, minutes]) =>
        around((french ?? spanish)!, past ? 30 : quarter ? 15 : to ? -15 : Number(minutes ?? 0)),
    ) ??
    // Nine PM, ten o'clock, neun Uhr
    reader.take(
      new RegExp(
        `${hour}\\s*(?:o['’]clock(?:\\s*${half})?|uhr(?!\\p{L})(?:\\s*(\\d{2})(?![\\d.,%]|\\s*[$€£¥\\p{L}]))?)`,
      ),
      ([, h, x, minutes]) => around(h!, Number(minutes ?? 0), x),
    ) ??
    reader.take(
      new RegExp(`(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\\s+${half}`),
      ([, h, x]) => around(h!, 0, x),
    ) ??
    reader.take(
      new RegExp(
        `(?:(?<!\\p{L})(?:at|um)|${anyOf(words.around)})\\s+(?!once?\\b)(${anyOf(Object.keys(words.numbers))})${after}`,
      ),
      ([, h]) => around(h!, 0),
    ) ??
    reader.take(
      new RegExp(`(?<!\\d)${clock}(?:\\s*${half}|\\s*uhr(?!\\p{L}))?(?!\\d)`),
      ([, h, m, x]) => at(Number(h), Number(m), x),
    ) ??
    reader.take(new RegExp(`(?<!\\d)(\\d{1,2})\\s*${half}`), ([, h, x]) => at(Number(h), 0, x)) ??
    reader.take(
      new RegExp(
        `([${han}\\d]{1,3})\\s*[点點時时시](?:\\s*(半|반|一刻|三刻|[${han}\\d]{1,3})\\s*[分분]?)?(?:钟|鐘)?`,
      ),
      ([, h, m]) => {
        const minutes = /^[半반]$/.test(m ?? '')
          ? 30
          : m === '一刻'
            ? 15
            : m === '三刻'
              ? 45
              : m
                ? count(m)
                : 0;
        return at(count(h!), minutes);
      },
    ) ??
    // 19h30 and 19 Uhr
    reader.take(/(?<!\d)(\d{1,2})\s*(?:h\s*(\d{2})?|uhr)(?!\p{L})/u, ([, h, m]) =>
      at(Number(h), Number(m ?? 0)),
    ) ??
    reader.take(find(words.noon), () => '12:00') ??
    reader.take(find(words.midnight), () => '00:00') ??
    reader.take(
      /(?<!\p{L})(?:at|um|à|a las?|around|gegen|vers)\s+(\d{1,2})(?![\d\p{L}.,%]|\s*[$€£¥])/u,
      ([, h]) => at(Number(h)),
    );
  const time = range?.time ?? single();
  let until =
    time && !range
      ? reader.take(new RegExp(`${GAP}${to}(?=[${han}\\d])`), () => true) && single()
      : undefined;
  // From 11 to 1 goes on after noon.
  if (time && until) until = afterNoon(time, until);
  if (time) reader.take(find(words.midday), () => true);
  for (const name of ['morning', 'afternoon', 'evening'] as const)
    // A bare "evening" belongs to the name of the plan when no time goes with it.
    if (time) reader.take(find(words[name]), () => true);
  return { time, endTime: range?.endTime ?? until, part };
}

/**
 * "Check out Thursday at 11" and "arrives 9:15" say how it ends. In Chinese the word can come last:
 * 周四退房, 9点15到达. It counts only when the rest says how it begins, or else leaving is the plan.
 */
function readEnding(
  reader: Reader,
  context: SentenceContext,
  names: readonly string[],
  stays: boolean,
) {
  const name = anyOf(names);
  const read = (rest: string) => {
    const own = new Reader(rest);
    const { time } = readTime(own, false, true);
    const day = stays ? (readTripDay(own, context) ?? readDay(own, context)) : undefined;
    return time || day ? { time, day, rest: own.rest } : undefined;
  };
  const last = stays
    ? `(?:^|[\\s,;，、]|${anyOf(words.checkIn)})([^\\s,;，、${GAP}]+?)`
    : `(\\d{1,2}[:：]\\d{2}|[${han}\\d]{1,3}\\s*[点點時时시][${han}\\d半반刻]{0,3}[分분]?)\\s*`;
  const others = new Reader(reader.rest);
  const found =
    others.take(
      new RegExp(`[\\s,;，、]*(?:${anyOf(words.and)}\\s*)?${name}\\s*[:：]?\\s*([^,;，、]+)`),
      ([, text]) => read(text!),
    ) ?? others.take(new RegExp(last + name), ([, text]) => read(text!));
  if (!found || !read(others.rest)) return undefined;
  reader.rest = clean(found.rest) ? `${others.rest} ${found.rest}` : others.rest;
  return found;
}

/** Dollars and yen signs stand for several currencies. The one of the trip comes first. */
function currencyOf(mark: string, own: string): string {
  const text = mark.toLowerCase();
  if (text === '$')
    return ['USD', 'AUD', 'CAD', 'NZD', 'SGD', 'HKD', 'TWD', 'MXN'].includes(own) ? own : 'USD';
  if (/^[¥￥]$/.test(text)) return own === 'CNY' ? 'CNY' : own === 'JPY' ? 'JPY' : 'CNY';
  // Chinese speakers say 块 for the money of wherever they are.
  if (/^[块塊]/.test(text) || (text === '元' && ['TWD', 'HKD'].includes(own))) return own;
  const known = Object.entries(words.currencies).find(([, names]) =>
    names.some((name) => name.toLowerCase() === text),
  );
  return known?.[0] ?? own;
}

function readPrice(reader: Reader, context: SentenceContext, paid: boolean): Price | undefined {
  const names = Object.values(words.currencies).flat();
  const amount = "(\\d[\\d.,’']*)\\s*(万|萬|千|만|천|k(?!\\p{L}))?";
  const signs = [...names.filter((name) => !latin.test(name.at(-1)!)), '$', '¥', '￥'];
  const front = `(${signs
    .filter((name) => /[^\p{L}]$/u.test(name))
    .sort((a, b) => b.length - a.length)
    .map(escape)
    .join('|')})`;
  const read = (
    number: string,
    scale: string | undefined,
    currency: string,
    mark?: string,
  ): Price | undefined => {
    const digits = 10 ** fractionDigits(currency);
    const minor = parseAmount(number.replace(/[.,’']$/, ''), currency);
    const times = !scale ? 1 : /[万萬만]/.test(scale) ? 10_000 : 1000;
    if (minor !== undefined) return { minor: minor * times, currency };
    // ¥58.5 is no yen.
    if (mark && /^[¥￥]$/.test(mark) && !scale && currency !== 'CNY')
      return read(number, scale, 'CNY');
    // 1.5万円 has decimals that the currency itself does not have.
    const value = Number(number.replace(',', '.'));
    return scale && value > 0 ? { minor: Math.round(value * times * digits), currency } : undefined;
  };
  return (
    reader.take(new RegExp(`${front}\\s*${amount}`), ([, mark, number, scale]) =>
      read(number!, scale, currencyOf(mark!, context.currency), mark),
    ) ??
    reader.take(
      new RegExp(`(?<![\\d:])${amount}\\s*(${anyOf([...names, '$', '¥'])})`),
      ([, number, scale, mark]) => read(number!, scale, currencyOf(mark!, context.currency)),
    ) ??
    // Taxi was 32.50
    reader.take(
      new RegExp(
        `${anyOf(words.total)}\\s*${amount}(?=\\s*(?:$|[${GAP},.;，。]|${anyOf(['for', ...words.each, ...words.with])}))`,
      ),
      ([, number, scale]) => read(number!, scale, context.currency),
    ) ??
    (paid
      ? // 买了3张票 counts tickets.
        reader.take(
          new RegExp(`(?<![\\d:])${amount}(?![\\d:]|\\s*[张張份个個杯瓶件位人晚天])`),
          ([, number, scale]) => read(number!, scale, context.currency),
        )
      : undefined) ??
    // 4.50 coffee, taxi 32. "Dinner for 3" and "3/5" are something else.
    (context.spends
      ? reader.take(
          new RegExp(
            `(?<![\\d:/.,千仟万萬百-])(?:(\\d+[.,]\\d{2})(?![\\d:/.,-])|(?<!(?:for|für|pour|para) )${amount}\\s*(?=$|${anyOf([...words.with, ...words.today, ...words.yesterday])}))`,
          ),
          ([, exact, number, scale]) => read(exact ?? number!, scale, context.currency),
        )
      : undefined)
  );
}

/** "Code 88123" and "ref KX-88" name a booking. The code for a door is something else. */
const readCode = (reader: Reader) =>
  reader.take(
    new RegExp(
      `(?<!(?:door|gate|entry|access|area|zip|postal|qr|pin|dress|promo|wifi|wi-fi)\\s)${anyOf(words.code)}\\s*(?:(?:number|no|nr|is|ist|est|es)(?!\\p{L})|是|为|為|は)?[\\s.:：#]*([A-Z\\d][A-Z\\d-]{3,15})(?![A-Z\\d:-]|[.,]\\d)`,
    ),
    ([, code]) =>
      (/\d/.test(code!) || /^[A-Z]{5,}$/.test(code!)) && !/^\d{4}-\d+-\d+$/.test(code!)
        ? code
        : undefined,
  );

function readKind(line: string): StopKind | undefined {
  const text = line.replace(new RegExp(anyOf(words.nearStay), 'giu'), '');
  let first: { kind: StopKind; at: number; length: number } | undefined;
  for (const [kind, names] of Object.entries(words.kinds)) {
    const match = find(names).exec(text);
    if (match && (!first || match.index < first.at))
      first = { kind: kind as StopKind, at: match.index, length: match[0].length };
  }
  return first?.kind;
}

/** Whom the sentence names, and who paid. */
function readPeople(reader: Reader, { people }: SentenceContext, priced: boolean) {
  const [me, ...others] = people;
  const by = `${anyOf(words.paid)}\\s+${anyOf(words.paidBy)}\\s+`;
  // The person who writes paid, unless someone else is named.
  reader.take(new RegExp(`${by}${anyOf(words.me)}`), () => true);
  const named = others.filter(({ name }) => find([name]).test(reader.rest));
  // Whoever treats the others gets nothing back. The words stay, because they say what it was.
  if (me && priced && reader.has(words.mine)) return { payer: me.id, people: [me.id] };
  if (!named.length) return {};
  const all = anyOf(named.map(({ name }) => name));
  const treats = priced
    ? named.find(({ name }) =>
        reader.take(
          new RegExp(`${anyOf([name])}(?:['’]s)?\\s*(?:a\\s+)?${anyOf(words.treat)}`),
          () => true,
        ),
      )
    : undefined;
  if (treats) return { payer: treats.id, people: [treats.id] };
  const host = priced
    ? named.find(({ name }) => reader.take(new RegExp(`${by}${anyOf([name])}`), () => true))
    : undefined;
  const before = named.find(({ name }) =>
    new RegExp(`${anyOf([name])}\\s*(?:has\\s+|hat\\s+|a\\s+)?${anyOf(words.paid)}`, 'iu').test(
      reader.rest,
    ),
  );
  if (before) reader.take(new RegExp(anyOf([before.name])), () => true);
  const payer = host ?? before;
  const company = new RegExp(
    `(?:${anyOf(words.with)}\\s*)${all}(?:\\s*${anyOf(words.and)}\\s*${all})*(?:\\s*(?:一起|と一緒に))?|${all}(?:と一緒に|と|랑|하고|와|과)`,
  );
  const together = reader.take(company, () => true);
  const going = together ? named.filter((person) => person !== payer || named.length === 1) : [];
  return {
    ...(payer ? { payer: payer.id } : {}),
    ...(together && me && going.length ? { people: [me.id, ...going.map(({ id }) => id)] } : {}),
  };
}

function clean(text: string) {
  const loose = anyOf(words.loose);
  const cjk = '[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}]';
  let title = text.trim();
  for (let before = ''; before !== title;) {
    before = title;
    title = title
      .replace(new RegExp(`^[\\s${GAP}]*(?:${anyOf(words.filler)})(?!街)`, 'iu'), '')
      .replace(new RegExp(`^[\\s${GAP}]*${GAP}\\s*${anyOf(words.leading)}\\s*`, 'iu'), '')
      // A word such as "at" or "on" that led to something that is gone.
      .replace(new RegExp(`(?<!check)(?:^|[\\s${GAP}])${loose}\\s*(?=${GAP}|$)`, 'giu'), (word) =>
        // LA is a city.
        word.includes('LA') ? word : GAP,
      )
      .replace(new RegExp(`(?<=${cjk})${loose}(?=${GAP})`, 'giu'), '')
      .replace(new RegExp(`${GAP}\\s*(?:的|に|で|の|に|へ|에|을|를|，|,|、)\\s*`, 'gu'), GAP)
      .replace(new RegExp(`^[\\s${GAP}\\p{P}]+|[\\s${GAP}\\p{P}]+$`, 'gu'), (edge) =>
        // Brackets and quotes belong to the name.
        /[)）」』”"!?！？]/.test(edge) ? edge.replaceAll(GAP, '').trim() : '',
      );
  }
  title = title
    .replace(new RegExp(`(${cjk})\\s*${GAP}\\s*(?=${cjk})`, 'gu'), '$1')
    .replace(new RegExp(`\\s*${GAP}\\s*`, 'gu'), ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return title.charAt(0).toLocaleUpperCase() + title.slice(1);
}

/**
 * Says in other words what the rest would not understand: 大后天 is in three days, 半夜12点 is 0:00,
 * AA splits a bill, and a taxi for 1200 has a price.
 */
const rewrite = (text: string) =>
  words.rewrites.reduce(
    (line, [said, meant]) => line.replace(new RegExp(said!, 'giu'), meant!),
    text,
  );

/** Reads one line. Everything it finds can still be changed in the form. */
export function readSentence(text: string, context: SentenceContext): Draft | undefined {
  const short = text
    .normalize('NFC')
    // 明晚 is short for 明天晚上, and 今早 for 今天早上.
    .replace(/([今明后後昨])([早晚])(?!上|餐|饭|飯)/g, (short, day: string, part: string) =>
      short === '今晚' ? short : `${day}天${part}上`,
    )
    // 周五晚 is not five nights.
    .replace(/((?:[周週]|星期|[礼禮]拜)[一二三四五六日天][早晚])(?!上|餐|饭|飯)/g, '$1上')
    // 小米付 is short for 小米付的.
    .replace(/(?<![已支豆])付(?=$|[\s，。,.])/g, '付的')
    .replace(/\s+/g, ' ')
    .trim();
  const whole = rewrite(short);
  // "Remind me to" is no part of what there is to do.
  const written = whole.replace(new RegExp(`^${anyOf(words.task)}[\\s:：,，]*(?=.)`, 'iu'), '');
  if (!written) return undefined;
  const asked = written !== whole;
  const line = writeDates(writeAmounts(written));
  const reader = new Reader(line);
  const paid = reader.has(words.paid);
  let kind = readKind(line);
  // What was paid already is an expense, and that has no place for a code.
  const code = paid ? undefined : readCode(reader);
  const number =
    // Chinese leaves no space around it.
    reader.take(
      /(?<![\p{Script=Latin}\p{N}])(?![GDCZTK]\d{1,4}(?:次|高铁|高鐵|动车|動車|火车|火車))([A-Z][A-Z\d]|\d[A-Z])(\s?)(\d{1,4})(?![\p{Script=Latin}\p{N}:次])/u,
      ([, carrier, space, digits]) => {
        const name = carrier!.toUpperCase();
        // The search ignores case. Small letters are only a flight when nothing else looks like it.
        const sure =
          name === carrier || (!space && /^[a-z]{2}$/.test(carrier!) && digits!.length > 2);
        return sure && !/^(AM|PM|ON|AT|IN|TO|NO|US|RM|HK|NT)$/.test(name)
          ? { kind: 'flight' as const, text: `${name} ${digits}` }
          : undefined;
      },
    ) ??
    reader.take(
      /(?<![\p{Script=Latin}\p{N}])([GDCZTK]\d{1,4})(?=次|高铁|高鐵|动车|動車|火车|火車|[^\p{L}\p{N}]|$)次?/u,
      (g) => (/^[A-Z]/.test(g[1]!) ? { kind: 'train' as const, text: g[1]! } : undefined),
    );
  if (number && kind !== 'train') kind = number.kind;
  const total = reader.has(words.total);
  let price = readPrice(reader, context, paid);
  const who = readPeople(reader, context, Boolean(price));
  if (price && reader.take(find(words.each), () => true))
    price = { ...price, minor: price.minor * (who.people ?? context.people).length };
  const perNight = anyOf(words.perNight);
  const nightly =
    price && reader.take(new RegExp(`${perNight}\\s*${GAP}|${GAP}\\s*${perNight}`), () => true);
  let nights = reader.take(
    new RegExp(
      `住?(${anyOf(Object.keys(words.numbers))}|[${han}\\d]{1,3})\\s*(?:个|個)?${anyOf(words.nights)}(?!上)`,
    ),
    ([, many]) => {
      const value = count(many!);
      return value && value < 100 ? value : undefined;
    },
  );
  if (nights && kind !== 'flight') kind = 'stay';
  const ending =
    kind === 'stay'
      ? readEnding(reader, context, words.checkOut, true)
      : moves(kind)
        ? readEnding(reader, context, words.arrive, false)
        : undefined;
  const tripDay = readTripDay(reader, context);
  const holiday = readHoliday(reader, context);
  const { time, endTime: until } = readTime(
    reader,
    reader.has(words.late) || Boolean(holiday?.night),
    moves(kind),
  );
  // Where clocks count to 24, an earlier arrival is on the next day.
  const whole24 = /(?<!\d)(?:1[3-9]|2[0-3])[:：]/.test(line);
  const ended = ending?.time;
  const endTime =
    until ?? (time && ended && moves(kind) && !whole24 ? afterNoon(time, ended) : ended);
  if (time && moves(kind)) {
    const leaves = anyOf(words.depart);
    reader.take(
      new RegExp(`${leaves}(?=\\s*(?:at\\s+)?${GAP})|(?<=${GAP}\\s{0,2})${leaves}`),
      () => true,
    );
  }
  const tonight = reader.take(find(words.tonight), () => context.today);
  const { clock } = context;
  const soon =
    time && clock && time < '05:00' && time < clock ? addDays(context.today, 1) : undefined;
  const day = tripDay ?? readDay(reader, context) ?? tonight ?? holiday?.day ?? soon;
  const stayed = day ? (nightsTo(day, ending?.day) ?? readNights(reader, context, day)) : undefined;
  if (kind === 'stay') {
    nights ??= stayed;
    if (!time) reader.take(find(words.evening), () => true);
  }
  if (price && nightly && nights) price = { ...price, minor: price.minor * nights };
  const booked = reader.take(find(words.booked), () => true) ?? Boolean(code);
  const unsure = () => reader.take(find(words.maybe), () => true);
  // 去 stays, because it says where.
  const wish =
    (reader.take(/想(?=去)/, () => true) ?? reader.take(find(words.wish), () => true)) && !day;
  const maybe = !booked && (unsure() || wish);
  while (maybe && unsure());

  const errand = new RegExp(`^${anyOf(words.errand)}.`, 'iu').test(written);
  const plain = !(price || day || nights || number || booked || maybe);
  if (!time && (asked || (errand && plain)))
    return { form: 'task', title: written.charAt(0).toLocaleUpperCase() + written.slice(1) };

  const planned = Boolean(time || nights || number || booked || maybe);
  if (price && (paid || (!planned && !(day && day > context.today)))) {
    while (reader.take(find([...words.paid, ...(total ? words.total : [])]), () => true));
    // 三个人 and "for the three of us" mean everyone.
    reader.take(
      new RegExp(
        `(?:for\\s+)?(?:all\\s+|the\\s+)?(${anyOf(Object.keys(words.numbers))}|[${han}\\d]{1,3})\\s*(?:of us|people|[个個]?人)`,
      ),
      ([, many]) => (count(many!) === context.people.length ? true : undefined),
    );
    return {
      form: 'expense',
      title: clean(reader.rest),
      price,
      ...(day ? { day } : {}),
      ...(who.payer ? { payer: who.payer } : {}),
      ...(who.people ? { sharedBy: who.people } : {}),
    };
  }
  // The nights say that it is a stay, so its name is enough.
  if (nights) {
    const named = reader.rest.replace(new RegExp(`${anyOf(words.checkIn)}\\s*`, 'iu'), GAP);
    if (clean(named)) reader.rest = named;
  }
  const said = clean(reader.rest);
  // 住大阪 stands under a night, where 住在 is written already.
  const title = (kind === 'stay' && /^入?住在?(\p{Script=Han}{2,}.*)$/u.exec(said)?.[1]) || said;
  const place = placeIn(said, kind) ?? (moves(kind) ? undefined : goal(reader.rest));
  return {
    form: day || time || nights || number ? 'stop' : 'idea',
    title,
    kind: kind ?? 'activity',
    ...(day ? { day } : {}),
    ...(time ? { time } : {}),
    ...(endTime ? { endTime } : {}),
    ...(nights ? { nights } : {}),
    ...(place ? { place } : {}),
    ...(number ? { number: number.text } : {}),
    ...(code ? { code } : {}),
    ...(price ? { price } : {}),
    ...(who.people && who.people.length < context.people.length ? { people: who.people } : {}),
    ...(booked ? { status: 'booked' as const } : maybe ? { status: 'maybe' as const } : {}),
  };
}

const moves = (kind: StopKind | undefined) =>
  kind === 'flight' || kind === 'train' || kind === 'transport';
const doing = '喂|吃|喝|看|逛|玩|见|走|住|买|找|接|拍照|散步|集合';

/** "Dinner at Nishiki" names its place. The words after "at" begin with a capital letter. */
function placeIn(title: string, kind: StopKind | undefined) {
  const found = new RegExp(`${anyOf(words.at)}\\s+(?:the\\s+)?(\\p{Lu}.*)$`, 'u').exec(title)?.[1];
  if (found) return found;
  return (
    new RegExp(`在(.{2,}?)(?:${doing}|$)`, 'u').exec(title)?.[1] ??
    (kind === 'stay' ? /住(?:在)?(\p{Script=Han}{2,})$/u.exec(title)?.[1] : undefined)
  );
}
/** Where a sentence goes to: 去奈良喂鹿, "go to the Kyoto Zoo". */
function goal(rest: string) {
  const chinese = new RegExp(
    `去(?!${doing}|[爬滑游潜购拍健泡骑打跑])([^${GAP}\\s\\p{P}]{2,}?)(?:${doing}|[${GAP}\\s\\p{P}]|$)`,
    'u',
  ).exec(rest)?.[1];
  return (
    chinese ??
    new RegExp(`(?:[Gg]o to|around)\\s+(?:the\\s+)?(\\p{Lu}[^${GAP},.]*)`, 'u')
      .exec(rest)?.[1]
      ?.trim()
  );
}

/** Money that came back. It is no expense, it makes the one it belongs to smaller. */
export const isRefund = (line: string) => find(words.refund).test(line);

export interface SaidTrip {
  place: string;
  startDay: string;
  endDay: string;
  /** The line calls it a trip. Without that it only may be one. */
  isNamed: boolean;
}
/**
 * "Trip to Rome Jan 11 to Feb 4" is a trip of its own, when its days are not those of the trip that
 * is open.
 */
export function readTrip(
  text: string,
  { startDay, endDay = startDay, ...context }: SentenceContext,
): SaidTrip | undefined {
  const line = writeDates(rewrite(text.normalize('NFC').replace(/\s+/g, ' ').trim()));
  if (readKind(line)) return undefined;
  const reader = new Reader(line);
  const journey = `(?:${anyOf(words.journeyOf)}\\s+)*${anyOf(words.journey)}`;
  const isNamed = reader.take(new RegExp(journey), () => true) ?? false;
  const first = readDay(reader, context);
  if (!first) return undefined;
  const many = `(${anyOf(Object.keys(words.numbers))}|[${han}\\d]{1,3})\\s*`;
  const nights =
    readNights(reader, context, first) ??
    reader.take(new RegExp(`${many}(?:个|個)?${anyOf(words.nights)}(?!上)`), ([, n]) =>
      count(n!),
    ) ??
    reader.take(new RegExp(`${many}${anyOf(words.days)}`), ([, n]) => (count(n!) ?? 0) - 1);
  if (!nights || nights < 1 || nights > 365) return undefined;
  const last = addDays(first, nights);
  if (startDay && endDay && first <= endDay && last >= startDay) return undefined;
  const place = clean(reader.rest);
  return place ? { place, startDay: first, endDay: last, isNamed } : undefined;
}

/** What one form takes. A longer text goes on in the next one, so that nothing is cut off. */
const longest = 300;

/**
 * A pasted plan for a day holds several things: 早9点西湖，下午3点灵隐寺. The first one comes back by
 * itself, and the rest waits for its own form. Words that only add to what stands before them stay.
 */
export function firstOf(text: string, context: SentenceContext): { first: string; rest: string } {
  const own = new RegExp(
    `^(?:${anyOf([...words.checkOut, ...words.arrive, ...words.depart])}|[-–—~～])`,
    'iu',
  );
  /** A line of its own needs less to be a plan than what stands behind a comma. */
  const stands = (part: string, isLine: boolean) => {
    if (!part || own.test(part)) return false;
    const draft = readSentence(part, context);
    if (!draft?.title || draft.form === 'task' || draft.form === 'idea') return false;
    if (draft.form === 'expense') return true;
    return Boolean(
      draft.time ?? draft.nights ?? draft.number ?? (isLine && !draft.code && draft.day),
    );
  };
  // "Tickets are booked:" only leads to the lines below it.
  const said = text.replace(/^(?:[^\d,，;；\n]*[:：!！]\s*[;；\n]\s*)+(?=\S)/u, '');
  for (const { index, 0: gap } of said.matchAll(
    /(?<!\d)[,，、]\s*|[,，、](?!\d)\s*|[;；。\n]\s*/gu,
  )) {
    if (index > longest) break;
    const [first, rest] = [said.slice(0, index).trim(), said.slice(index + gap.length).trim()];
    const next = rest.split(/(?<!\d)[,，、]|[,，、](?!\d)|[;；。\n]/u)[0]!.trim();
    const isLine = /[;；\n]/.test(gap);
    if (stands(next, isLine) && stands(first, isLine)) return { first, rest };
  }
  if (said.length <= longest) return { first: said, rest: '' };
  const start = said.slice(0, longest);
  const end = /^.*(?:[;；。\n]|[.!?！？]\s)|^.*[,，、]|^.*\s/su.exec(start)?.[0].length ?? longest;
  const first = start.slice(0, end).replace(/[\s,，、;；]+$/u, '');
  return { first, rest: said.slice(end).trim() };
}
