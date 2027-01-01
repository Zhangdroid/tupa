import words from '../../shared/words.json';
import { addDays } from '@tupa/app-web/time';
import { nextTime, weekdayOf, type Repeat } from './repeat';

// One line that a person wrote becomes a thing to do, with its day, time and repetition. It runs on
// the device, so it answers while someone types, and nothing is sent anywhere.

export interface Reading {
  /** The words that are left. */
  title: string;
  /** Such as 2026-12-24. */
  day?: string;
  time?: string;
  repeat?: Repeat;
  /** So many days before the departure of the trip. */
  lead?: number;
  /** The trip that the line names. */
  tripId?: string;
}
export interface SentenceContext {
  today: string;
  /** What the clock shows, such as 14:05. */
  now: string;
  /** Whether 4/5 is the fifth of April. */
  monthFirst: boolean;
  /** Trips that are not over, the next one first, with every name they go by. */
  trips: readonly { id: string; names: readonly string[] }[];
}

/** Stands where something was understood and taken out. */
const GAP = '\u0001';
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const latin = /[\p{Script=Latin}\p{N}]/u;
/** Any of these words. One in Latin letters stands alone, others can touch their neighbors. */
function anyOf(list: readonly string[]) {
  const sorted = [...list].sort((a, b) => b.length - a.length);
  const own = sorted.filter((word) => latin.test(word[0]!)).map(escape);
  const others = sorted.filter((word) => !latin.test(word[0]!)).map(escape);
  const parts = [
    ...(own.length ? [`(?<!\\p{L})(?:${own.join('|')})(?!\\p{L})`] : []),
    ...(others.length ? [`(?:${others.join('|')})`] : []),
  ];
  return `(?:${parts.join('|')})`;
}

const han = '一二两兩三四五六七八九十';
/** 7, 七 or 二十三, also `three`. */
function count(text: string): number | undefined {
  if (/^\d+$/.test(text)) return Number(text);
  const named = (words.numbers as Record<string, number>)[text.toLowerCase()];
  if (named !== undefined) return named;
  const digit = (one: string) => '〇一二三四五六七八九'.indexOf(one.replace(/[两兩]/, '二'));
  if (!new RegExp(`^[${han}]+$`).test(text)) return undefined;
  const [tens, ones] = text.split('十');
  if (ones === undefined) return tens!.length === 1 ? digit(tens!) : undefined;
  return (tens ? digit(tens) : 1) * 10 + (ones ? digit(ones) : 0);
}
const number = `(\\d{1,3}|[${han}]{1,3}|${anyOf(Object.keys(words.numbers))})`;

const pad = (value: number) => String(value).padStart(2, '0');
const isDay = (day: string) =>
  !Number.isNaN(Date.parse(day)) && new Date(day).toISOString().startsWith(day);

const made = new Map<string, RegExp>();
const pattern = (source: string) => {
  const found = made.get(source) ?? new RegExp(source, 'giu');
  made.set(source, found);
  return found;
};

class Reader {
  constructor(public rest: string) {}
  /** Takes the first match out, if `use` can make sense of it. */
  take<T>(source: string, use: (groups: (string | undefined)[]) => T | undefined): T | undefined {
    for (const match of this.rest.matchAll(pattern(source))) {
      const value = use([...match]);
      if (value === undefined) continue;
      const end = match.index + match[0].length;
      this.rest = this.rest.slice(0, match.index) + GAP + this.rest.slice(end);
      return value;
    }
    return undefined;
  }
  word = <T>(list: readonly string[], value: T) => this.take(anyOf(list), () => value);
}

const weekdays = `(${words.weekdays.map(anyOf).join('|')})`;
/** Mondays, montags, lundis. */
const someDays = anyOf(
  words.weekdays.flat().flatMap((name) => (latin.test(name) ? [name, `${name}s`] : [name])),
);
const weekdayIn = (text: string) =>
  words.weekdays.findIndex((names) =>
    names.some((name) => [name, `${name}s`].includes(text.toLowerCase())),
  );
const shortDay = `(?<!\\p{L})(?:${words.short.flat().join('|')})`;
/** Of a week that begins on Monday. */
const mondayOf = (day: string) => addDays(day, -((weekdayOf(day) + 6) % 7));
/** The next such day from today on. */
const comingDay = (today: string, weekday: number) =>
  addDays(today, (weekday - weekdayOf(today) + 7) % 7);

/** Every Monday and Thursday, every 2 weeks, 每周一三五, daily. */
function readRepeat(reader: Reader): { repeat: Repeat; part?: Part } | undefined {
  const every = anyOf(words.every);
  const part = reader.word(words.mornings, 'morning') ?? reader.word(words.nights, 'evening');
  if (part) return { repeat: { unit: 'day', every: 1 }, part };
  if (reader.word(words.workdays, true))
    return { repeat: { unit: 'week', every: 1, days: [1, 2, 3, 4, 5] } };
  const isWeekend = reader.take(
    `每(?:个|個)?(?:周|週)末|毎週末|매주\\s*주말|주말마다|${every}\\s*(?:weekend|wochenende|week-end|fin de semana)`,
    () => true,
  );
  if (isWeekend) return { repeat: { unit: 'week', every: 1, days: [6] } };
  const other = reader.take(
    `(?<!\\p{L})(?:every\\s+(?:other|second)|jeden\\s+zweiten)\\s+(${someDays})|隔(?:周|週)的?(?:周|週|星期)?([一二三四五六日])(?!\\p{Script=Han}?[个個])`,
    ([, name, han]) => (name ? weekdayIn(name) : '日一二三四五六'.indexOf(han!)),
  );
  if (other !== undefined) return { repeat: { unit: 'week', every: 2, days: [other] } };
  // 每周一、三、五
  const short = reader.take(
    '每(?:个|個)?(?:周|週|星期|礼拜|禮拜)([一二三四五六日天](?:[、，,和]?(?:周|週|星期)?[一二三四五六日天])*)(?!\\p{Script=Han}*[个個]月)',
    ([, list]) =>
      Array.from(list!).flatMap(
        (one) => '日一二三四五六'.indexOf(one.replace('天', '日')) + 1 || [],
      ),
  );
  if (short?.length)
    return {
      repeat: { unit: 'week', every: 1, days: short.map((at) => at - 1).sort((a, b) => a - b) },
    };
  const and = '\\s*(?:,|、|&|and|und|et|y|와|と)\\s*(?:(?:les|los)\\s+)?';
  const named = reader.take(
    `(?:${every}|(?<!\\p{L})on(?=\\s+\\p{L}+days))\\s*(${someDays}(?:${and}${someDays})*)`,
    ([, list]) => [
      ...new Set([...list!.matchAll(pattern(someDays))].map(([one]) => weekdayIn(one))),
    ],
  );
  if (named) return { repeat: { unit: 'week', every: 1, days: named.sort((a, b) => a - b) } };
  const units = Object.entries(words.units) as [Repeat['unit'], string[]][];
  const unitNames = units.map(([, names]) => anyOf(names)).join('|');
  const read = ([, amount, name]: (string | undefined)[]): Repeat | undefined => {
    const n = count(amount!);
    const unit = units.find(([, names]) => names.includes(name!.toLowerCase()))?.[0];
    return n && unit ? { unit, every: n } : undefined;
  };
  const some =
    reader.take(`${every}\\s*${number}\\s*(${unitNames})(?:마다|ごと)?`, read) ??
    reader.take(`${number}\\s*(${unitNames})(?:마다|ごとに?|おきに?)`, read);
  if (some) return { repeat: some };
  if (reader.word(['every other day', '隔天', '隔日', '一日おき'], true))
    return { repeat: { unit: 'day', every: 2 } };
  if (reader.word(['every other week', 'biweekly', '隔周', '隔週', '격주로', '격주'], true))
    return { repeat: { unit: 'week', every: 2 } };
  const unit =
    reader.word(words.daily, 'day' as const) ??
    reader.word(words.weekly, 'week' as const) ??
    reader.word(words.monthly, 'month' as const) ??
    reader.word(words.yearly, 'year' as const);
  return unit && { repeat: { unit, every: 1 } };
}

/** What people say in short, in the words that the rest of this file reads. */
const inFull = (line: string) =>
  line
    // “今晚” has its own place in the list.
    .replace(
      /(?<![以之然饭飯最午随隨今])(大?[后後](?=[晚早])|明(?=[晚早])|今(?=早))(晚|早)(?![上晨饭飯餐安点點日])/gu,
      '$1天$2上',
    )
    .replace(
      /(?<=^|[天日一二三四五六号號]|[^\p{Script=Han}])(早|晚)(?=[一二两兩三四五六七八九十\d]{1,3}\s*[点點:：])/gu,
      '$1上',
    )
    .replace(/每?(?:周|週|星期)一(?:到|至|-)(?:周|週|星期)?五(?:的?每天)?/g, '工作日')
    // Fri 3pm, next Wed. On their own these are other words too, such as sun and sat.
    .replace(
      new RegExp(
        `(?<=(?<!\\p{L})(?:on|next|this|by|every|until|other)\\s+)${shortDay}(?!\\p{L})|${shortDay}(?=\\s+(?:at\\s+)?\\d{1,2}(?::\\d\\d|\\s*[ap]\\.?m)|\\s+at\\s)`,
        'giu',
      ),
      (name) =>
        words.weekdays[words.short.findIndex((all) => all.includes(name.toLowerCase()))]![0]!,
    );

/** Three days before the trip, 出发前一天, 出発の3日前. */
function readLead(reader: Reader, names: readonly string[]) {
  const [day, week] = [anyOf(words.units.day), anyOf(words.units.week)];
  const goal = anyOf([...words.leaving, ...names]);
  const length = (amount: string | undefined, unit: string) => {
    const n = amount === undefined ? 1 : count(amount);
    return n && n * (words.units.week.includes(unit.toLowerCase()) ? 7 : 1);
  };
  const eastern = `[去回]?${anyOf([...words.leavingCjk, ...names])}`;
  return (
    reader.take(
      `(?:${number}|(?<!\\p{L})(?:the|a|am|la|el|le|una|un|eine|einen))\\s+(${day}|${week}|veille|víspera)\\s+${anyOf(words.before)}\\s+${goal}`,
      ([, amount, unit]) => length(amount, unit!),
    ) ??
    reader.take(
      `${eastern}(?:的)?前\\s*${number}\\s*(${day}|${week})|${eastern}\\s*${number}\\s*(${day}|${week})\\s*(?:前|전)`,
      ([, a, u, b, v]) => length(a ?? b, (u ?? v)!),
    ) ??
    reader.take(
      `${eastern}的?(?:当天|當天|那天|当日|當日|당일)|(?<!\\p{L})(?:on\\s+)?the\\s+day\\s+(?:of\\s+(?:the\\s+)?departure|(?:we|i)\\s+leave)(?!\\p{L})`,
      () => 0,
    ) ??
    reader.take(`${eastern}(?:前夜|前晚|前日|전날)|${eastern}的?前(?:一天|一晚)`, () => 1)
  );
}

function readDay(reader: Reader, context: SentenceContext): string | undefined {
  const { today, monthFirst } = context;
  /** The next such date. */
  const dated = (month: number, date: number) => {
    const year = Number(today.slice(0, 4));
    return [year, year + 1]
      .map((one) => `${one}-${pad(month)}-${pad(date)}`)
      .find((day) => isDay(day) && day >= today);
  };
  const month = `(${words.months.map(anyOf).join('|')})\\.?`;
  const monthOf = (text: string) =>
    words.months.findIndex((names) => names.includes(text.toLowerCase())) + 1;
  const ending = '(?:st|nd|rd|th|\\.|er)?';
  const lead = '(?:(?<!\\p{L})(?:on|am|le|el|by|the)\\s+)*';
  const inside = (amount: string | undefined, unit: string | undefined) => {
    const n = count(amount!);
    const name = unit!.toLowerCase();
    if (!n) return undefined;
    if (words.units.day.includes(name)) return addDays(today, n);
    if (words.units.week.includes(name)) return addDays(today, n * 7);
    const months = words.units.month.includes(name) ? n : n * 12;
    return nextTime({ unit: 'month', every: months, from: today }, today);
  };
  const units = Object.values(words.units).map(anyOf).join('|');
  /** The last day of the month that is so many months away. */
  const lastDay = (months: number) => {
    const [year, month] = today.split('-').map(Number) as [number, number];
    return new Date(Date.UTC(year, month + months, 0)).toISOString().slice(0, 10);
  };
  return (
    reader.take(
      `(?:下[个個]?月|来月|來月)の?\\s*(?:([${han}\\d]{1,3})\\s*[号號日]|(初)|[底末])`,
      ([, date, first]) => {
        const last = lastDay(1);
        const wanted = first ? 1 : date ? count(date) : Number(last.slice(8));
        const day = wanted && `${last.slice(0, 8)}${pad(wanted)}`;
        return day && isDay(day) ? day : undefined;
      },
    ) ??
    reader.word(words.monthEnd, lastDay(0)) ??
    reader.word(words.yearEnd, `${today.slice(0, 4)}-12-31`) ??
    reader.take('(\\d{4})-(\\d{1,2})-(\\d{1,2})', ([, y, m, d]) => {
      const day = `${y}-${pad(Number(m))}-${pad(Number(d))}`;
      return isDay(day) ? day : undefined;
    }) ??
    reader.take(
      `([${han}\\d]{1,3})\\s*[月월]\\s*([${han}\\d]{1,3})\\s*(?:[日号號일]|(?=\\D|$))`,
      ([, m, d]) => dated(count(m!) ?? 0, count(d!) ?? 0),
    ) ??
    reader.take(`${lead}${month}\\s+(\\d{1,2})${ending}(?![\\d:])`, ([, m, d]) =>
      dated(monthOf(m!), Number(d)),
    ) ??
    reader.take(`${lead}(\\d{1,2})${ending}\\s+(?:of\\s+|de\\s+)?${month}`, ([, d, m]) =>
      dated(monthOf(m!), Number(d)),
    ) ??
    reader.take(`${lead}(?<![\\d/.])(\\d{1,2})[/](\\d{1,2})(?![\\d/])`, ([, a, b]) => {
      const [m, d] = monthFirst ? [a, b] : [b, a];
      return dated(Number(m), Number(d));
    }) ??
    reader.take(
      `(?<!\\p{L})(?:in|dans|en)\\s+${number}\\s+(${units})|${number}\\s*(${units})\\s*(?:后|後|之后|之後|以后|以後|후|뒤)`,
      ([, a, u, b, v]) => inside(a ?? b, u ?? v),
    ) ??
    reader.word(['大后天', '大後天', 'しあさって', '글피'], addDays(today, 3)) ??
    reader.word(words.dayAfter, addDays(today, 2)) ??
    // "Morgen" is also the morning, as in "Samstag Morgen", and "am Morgen".
    reader.take(`(?<!am\\s+)${anyOf(words.tomorrow)}`, () => addDays(today, 1)) ??
    reader.word(words.today, today) ??
    reader.take(
      `下[个個]?(?:周|週)末|来週末|來週末|다음\\s*주말|(?<!\\p{L})next\\s+weekend(?!\\p{L})`,
      () => addDays(mondayOf(today), 12),
    ) ??
    // 下周三 is in the week after this one. "Next Wednesday" is the coming one.
    reader.take(
      `(?:下|来|다음\\s*)个?個?(?:周|週|星期|礼拜|주)(?:の)?\\s*([一二三四五六日天](?!\\p{Script=Han}?[个個])|[日月火水木金土월화수목금토일](?:曜日?|요일))`,
      ([, name]) => {
        const at =
          name!.length === 1
            ? '日一二三四五六'.indexOf(name!.replace('天', '日'))
            : weekdayIn(name!);
        return at < 0 ? undefined : addDays(mondayOf(today), 7 + ((at + 6) % 7));
      },
    ) ??
    reader.take(`(?:${anyOf(words.next)}\\s*)*${weekdays}`, ([all, name]) => {
      const day = comingDay(today, weekdayIn(name!));
      const isNext = /^(?:next|nächste)/i.test(all!);
      return isNext && day === today ? addDays(day, 7) : day;
    }) ??
    reader.take(anyOf(words.weekend), () =>
      weekdayOf(today) === 0 ? today : comingDay(today, 6),
    ) ??
    reader.word(words.nextWeek, addDays(mondayOf(today), 7)) ??
    reader.take(anyOf(words.nextMonth), () => {
      const first = `${today.slice(0, 8)}01`;
      return nextTime({ unit: 'month', every: 1, from: first }, today);
    }) ??
    reader.take(
      `(?:这个?月|這個?月|本月|今月の?)?([${han}\\d]{1,3})\\s*[号號](?![楼樓线电電])|${lead}(?<!\\p{L})the\\s+(\\d{1,2})(?:st|nd|rd|th)(?!\\p{L})|(?:毎月|每月|매월)\\s*([\\d]{1,2})\\s*[日일]`,
      ([, a, b, c]) => {
        const date = count((a ?? b ?? c)!);
        if (!date || date > 31) return undefined;
        for (let day = today, i = 0; i < 62; day = addDays(day, 1), i++)
          if (Number(day.slice(8)) === date) return day;
        return undefined;
      },
    )
  );
}

/** In two hours, 半小时后. What the clock then shows, which can be tomorrow. */
function readSpan(reader: Reader, { today, now }: SentenceContext) {
  const [minute, hour] = [anyOf(words.minutesLong), anyOf(words.hoursLong)];
  const half = '(?:half\\s+an?|半個|半个|半|einer\\s+halben|une\\s+demi-?|media)';
  const one = '(?:an?|einer|une|una)';
  const amount = `(${half}|${one}(?=\\s)|\\d{1,3}|[${han}]{1,3}|${anyOf(Object.keys(words.numbers))})`;
  const span = reader.take(
    `(?<!\\p{L})(?:in|dans|en)\\s+${amount}\\s*(${hour}|${minute})|${amount}\\s*(${hour}|${minute})\\s*(?:之后|之後|以后|以後|后|後|후에?|뒤에?)`,
    ([, a, u, b, v]) => {
      const [much, unit] = [(a ?? b)!.toLowerCase(), (u ?? v)!.toLowerCase()];
      const n = new RegExp(`^${half}$`, 'iu').test(much)
        ? 0.5
        : (count(much) ?? (new RegExp(`^${one}$`).test(much) ? 1 : undefined));
      return n && Math.round(n * (words.hoursLong.includes(unit) ? 60 : 1));
    },
  );
  if (!span) return undefined;
  const at = Number(now.slice(0, 2)) * 60 + Number(now.slice(3)) + span;
  return {
    day: addDays(today, Math.floor(at / 1440)),
    time: `${pad(Math.floor((at % 1440) / 60))}:${pad(at % 60)}`,
  };
}

type Part = 'morning' | 'afternoon' | 'evening';
const usual: Record<Part, string> = { morning: '09:00', afternoon: '15:00', evening: '20:00' };

function readTime(reader: Reader, hasDay: boolean, known?: Part): string | undefined {
  const parts = {
    morning: anyOf(words.morning),
    afternoon: anyOf(words.afternoon),
    evening: anyOf([...words.evening, ...words.tonight]),
  };
  const partOf = (text: string | undefined): Part | undefined =>
    text === undefined
      ? undefined
      : (Object.keys(parts) as Part[]).find((name) =>
          new RegExp(`^\\s*${parts[name]}\\s*$`, 'iu').test(text),
        );
  const any = `(${Object.values(parts).join('|')})`;
  const at = (hours: number | undefined, minutes = 0, mark?: string, part?: Part) => {
    if (hours === undefined || hours > 24 || minutes > 59) return undefined;
    let hour = hours % 24;
    const half = mark?.[0]?.toLowerCase();
    if (half === 'p' && hour < 12) hour += 12;
    if (half === 'a' && hour === 12) hour = 0;
    if (!half && part && part !== 'morning' && hour < 12) hour += 12;
    // Nobody has to do something at three in the night.
    if (!half && !part && hour > 0 && hour < 7) hour += 12;
    return `${pad(hour)}:${pad(minutes)}`;
  };
  const mark = '(a\\.?m\\.?|p\\.?m\\.?)(?!\\p{L})';
  const before = '(?:(?<!\\p{L})(?:at|um|à|a\\s+las?|by|gegen|vers)\\s+)?';
  const between = `[\\s${GAP}]*`;
  /** A part of the day beside a time belongs to it. */
  const beside = (
    time: string,
    use: (groups: (string | undefined)[], part?: Part) => string | undefined,
  ) =>
    reader.take(`(?:${any}${between})?${before}${time}(?:${between}${any})?`, (groups) =>
      use(groups, partOf(groups[1]) ?? partOf(groups.at(-1)) ?? known),
    );
  return (
    beside(`(?<![\\d.,])(\\d{1,2})(?:[:：.](\\d{2}))?\\s*${mark}`, ([, , h, m, half]) =>
      Number(h) <= 12 ? at(Number(h), Number(m ?? 0), half) : undefined,
    ) ??
    beside('(?<![\\d.,])(\\d{1,2})[:：](\\d{2})(?!\\d)(?:\\s*uhr)?', ([, , h, m], part) =>
      /^0/.test(h!) || part === 'morning'
        ? at(Number(h), Number(m), 'a')
        : at(Number(h), Number(m), undefined, part),
    ) ??
    beside(
      `([${han}\\d]{1,3})\\s*(?:点|點|時|시)(?:\\s*(半|반|[一二三]刻|[${han}\\d]{1,3})\\s*(?:分|분)?)?(?:钟|鐘|に|에)?`,
      ([, , h, m], part) => {
        const minutes = !m
          ? 0
          : /[半반]/.test(m)
            ? 30
            : m.endsWith('刻')
              ? count(m[0]!)! * 15
              : count(m);
        return at(count(h!), minutes, part === 'morning' ? 'a' : undefined, part);
      },
    ) ??
    beside('(?<![\\d.,])(\\d{1,2})\\s*(?:uhr|h)(?:\\s*(\\d{2}))?(?!\\p{L})', ([, , h, m], part) =>
      at(Number(h), Number(m ?? 0), part === 'morning' ? 'a' : undefined, part),
    ) ??
    beside(
      '(?:(?<!\\p{L})(?:at|a\\s+las?)\\s+)(\\d{1,2})(?![\\d:.,/]|\\s*\\p{L}*(?:%|euro|dollar|€))',
      ([, , h], part) => at(Number(h), 0, part === 'morning' ? 'a' : undefined, part),
    ) ??
    reader.word(words.noon, '12:00') ??
    reader.word(words.midnight, '23:59') ??
    reader.word(words.tonight, usual.evening) ??
    (hasDay
      ? reader.take(
          `${GAP}\\s*(?:früh|${any})|${any}(?=\\s*${GAP})`,
          ([, a, b]) => usual[partOf(a ?? b) ?? 'morning'],
        )
      : undefined) ??
    // Alone only when it can be nothing else: "in the evening", 晚上.
    reader.take(
      `(?<!\\p{L})in\\s+the\\s+(morning|afternoon|evening)(?!\\p{L})|(早上|上午|下午|晚上|傍晚|午後|아침에|오후에|저녁에)`,
      ([, a, b]) => usual[partOf(a ?? b) ?? 'morning'],
    )
  );
}

/** What is left, without the small words that belonged to a day or a time. */
function tidy(rest: string) {
  const loose = anyOf(words.loose);
  let text = rest;
  for (let before = ''; before !== text;) {
    before = text;
    text = text
      .replace(new RegExp(`${loose}\\s*${GAP}`, 'giu'), GAP)
      .replace(
        new RegExp(`${GAP}\\s*(?:[的の,，、:：;；.。-]|に|에(?!\\p{L}))\\s*`, 'gu'),
        `${GAP} `,
      )
      // 12月31号之前, on the 1st of every month.
      .replace(
        new RegExp(
          `${GAP}\\s*(?:之前|以前|前(?![往去台面后後任辈排])|までに?|까지)|${GAP}\\s*of\\s*(?=${GAP})`,
          'gu',
        ),
        GAP,
      )
      .replace(new RegExp(`${GAP}\\s*${GAP}`, 'g'), GAP);
  }
  const han = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}';
  text = text
    .replace(new RegExp(`(?<=[${han}])\\s*${GAP}\\s*(?=[${han}])`, 'gu'), '')
    .replaceAll(GAP, ' ')
    .replace(/\s+([,.!?;:])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,，、;；:：.。-]+|[\s,，、;；:：-]+$/g, '');
  return text;
}

export function readSentence(line: string, context: SentenceContext): Reading {
  const { today, now } = context;
  const asked = new RegExp(`^(?:${words.remindMe.map(escape).join('|')})\\s*`, 'iu');
  const plain = line.trim().replace(asked, '') || line.trim();
  const reader = new Reader(` ${inFull(plain)} `);
  const names = (list: readonly string[]) => list.filter((name) => Array.from(name).length > 1);
  const trip = context.trips.find((one) =>
    names(one.names).some((name) => pattern(anyOf([name])).test(line) || line.includes(name)),
  );
  // Regular expressions with a `g` remember where they were.
  for (const one of made.values()) one.lastIndex = 0;
  const lead = context.trips.length
    ? readLead(reader, names(trip?.names ?? context.trips.flatMap((one) => one.names)))
    : undefined;
  const again = lead === undefined ? readRepeat(reader) : undefined;
  const span = lead === undefined && !again ? readSpan(reader, context) : undefined;
  let day = span?.day ?? (lead === undefined ? readDay(reader, context) : undefined);
  const time =
    span?.time ??
    readTime(reader, Boolean(day ?? again ?? lead), again?.part) ??
    (again?.part && usual[again.part]);
  if (time && !day && !again && lead === undefined) day = time > now ? today : addDays(today, 1);
  let repeat = again?.repeat;
  if (repeat) {
    const from: string = day ?? today;
    // The first time is the first day that fits, which can be today.
    if (!day || repeat.days) day = nextTime({ ...repeat, from }, addDays(from, -1));
    if (time && day === today && time <= now) day = nextTime({ ...repeat, from: day }, day);
    repeat = { ...repeat, from: day! };
  }
  const found = trip ?? (lead === undefined ? undefined : context.trips[0]);
  // Without anything understood the words stay as they were written.
  const title = (reader.rest.includes(GAP) && tidy(reader.rest)) || plain;
  return {
    title: plain === line.trim() ? title : title[0]!.toUpperCase() + title.slice(1),
    ...(day && { day }),
    ...(time && lead === undefined && { time }),
    ...(repeat && { repeat }),
    ...(lead !== undefined && { lead }),
    ...(found && { tripId: found.id }),
  };
}

/** A list that was pasted, one thing for each line, without its points and boxes. */
export const linesOf = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*+•·]\s+|\d+[.)、]\s*)?(?:\[[ xX]?\]\s*)?/, '').trim())
    .filter(Boolean);
