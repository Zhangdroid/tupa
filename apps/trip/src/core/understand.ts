import type { Understand } from '@tupa/assistant';
import words from '../../shared/words.json';
import type { StopKind } from './model';
import { fractionDigits } from './money';
import type { Draft, SentenceContext, StopDraft } from './sentence';
import { addDays } from './time';

// `readSentence` fills the form at once, offline. A model then reads the same line and knows more
// ways to say things. This file asks it, and trusts only what the line really says.

const kinds = ['activity', 'meal', 'stay', 'flight', 'train', 'transport', 'expense'] as const;
/** A model reads a longer list worse, and few trips are longer. */
const mostDays = 40;

const weekday = (day: string, locale: string) =>
  new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(new Date(day));

/** Names every day that a line can mean, so the model picks one and never counts by itself. */
function calendar({ today, startDay, endDay }: SentenceContext) {
  const names = new Map<string, string[]>();
  const add = (day: string, ...more: string[]) =>
    names.set(day, [...(names.get(day) ?? []), ...more]);
  add(addDays(today, -1), 'yesterday 昨天');
  add(today, 'today 今天');
  add(addDays(today, 1), 'tomorrow 明天');
  add(addDays(today, 2), 'day after tomorrow 后天');
  const trip: string[] = [];
  if (startDay)
    for (let day = startDay; day <= (endDay ?? startDay) && trip.length < mostDays;) {
      trip.push(day);
      day = addDays(day, 1);
    }
  else for (let after = 3; after < 14; after++) add(addDays(today, after));
  trip.forEach((day, index) => {
    add(day, `trip day ${index + 1} 第${index + 1}天`);
    if (index === 0) add(day, 'arrival, first day 到的那天');
    if (day === endDay) add(day, 'last day, return 最后一天 回来那天');
    if (index > 0 && addDays(day, 1) === endDay) add(day, 'day before leaving 倒数第二天');
  });
  const feasts: Record<string, string> = {
    '12-24': 'Christmas Eve 平安夜',
    '12-25': 'Christmas 圣诞节',
    '12-31': 'New Year’s Eve 跨年夜',
    '01-01': 'New Year 元旦',
    '02-14': 'Valentine’s Day 情人节',
  };
  return [...names.keys()].sort().map((day) => {
    const index = trip.indexOf(day);
    const feast = feasts[day.slice(5)];
    return {
      day,
      // The model repeats this label, so it says again what it means before it commits to a date.
      label: `${weekday(day, 'en')} ${weekday(day, 'zh')}, ${index < 0 ? names.get(day)!.join(' ') : `day ${index + 1}`}, ${day}`,
      names: [...names.get(day)!, ...(feast ? [feast] : [])].join(', '),
    };
  });
}

/** The question for the model. */
export function question(line: string, context: SentenceContext) {
  const days = calendar(context);
  const names = [...new Set(context.people.map(({ name }) => name))];
  const [me = 'Me', other] = names;
  const or = (type: string) => ({ type: [type, 'null'] });
  const properties = {
    kind: { type: 'string', enum: [...kinds] },
    day: { type: 'string', enum: ['none', ...days.map(({ label }) => label)] },
    time: or('string'),
    endTime: or('string'),
    nights: or('integer'),
    place: or('string'),
    people: { type: 'array', items: { type: 'string', enum: names.length ? names : [me] } },
    number: or('string'),
    amount: or('number'),
    payer: { type: 'string', enum: ['none', ...names] },
    maybe: { type: 'boolean' },
    title: { type: 'string' },
  };
  const nothing = {
    day: 'none',
    time: null,
    endTime: null,
    nights: null,
    place: null,
    people: [] as string[],
    number: null,
    amount: null,
    payer: 'none',
    maybe: false,
  };
  const first = days.find(({ day }) => day === (context.startDay ?? context.today))!.label;
  return {
    text: line,
    instructions: `You turn one sentence about a trip into a form. Write JSON only. Use null for everything the sentence does not say. Never guess.

kind: activity (sight, walk, show), meal (eating, drinks), stay (hotel), flight, train, transport (taxi ride, bus, rental car), expense (money already spent, also for a taxi, tickets or a meal).
day: one of these, or "none" when the sentence names no day.
${days.map(({ label, names }) => `"${label}": ${names}`).join('\n')}
time, endTime: 24 hours HH:MM. 下午两点半 = 14:30, 晚上七点 = 19:00, dinner at 7 = 19:00. "Evening" alone is no time.
nights: number of nights, only for stay.
place: the name of the place as spoken, without words for time.
people: names from ${JSON.stringify(names)} that the sentence mentions. ${JSON.stringify(me)} is the speaker.
number: flight or train number.
amount: the money as a number. 八十五块 = 85, 一百二 = 120.
payer: who paid, or "none".
maybe: true only when they are unsure.
title: a short name in the language of the sentence, without date, time or price.`,
    schema: {
      type: 'object',
      properties,
      required: Object.keys(properties),
      additionalProperties: false,
    },
    examples: [
      {
        text: `第一天晚上六点${other ? `跟${other}` : ''}去唐人街吃火锅`,
        value: {
          kind: 'meal',
          ...nothing,
          day: first,
          time: '18:00',
          place: '唐人街',
          people: other ? [other] : [],
          title: '吃火锅',
        },
      },
      {
        text: `Coffee was 12 dollars${other ? `, ${other} paid` : ''}`,
        value: {
          kind: 'expense',
          ...nothing,
          amount: 12,
          payer: other ?? 'none',
          title: 'Coffee',
        },
      },
      {
        text: 'maybe the science museum sometime',
        value: {
          kind: 'activity',
          ...nothing,
          place: 'science museum',
          maybe: true,
          title: 'Science museum',
        },
      },
    ],
  };
}

const plain = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}]/gu, '');
const pieces = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .match(
      /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[\p{L}\p{N}]+/gu,
    ) ?? [];
/** Most of it stands in the line, so the model did not make it up or translate it. */
function isFrom(line: string, text: string) {
  const all = pieces(text);
  const here = plain(line);
  return all.length > 0 && all.filter((one) => here.includes(one)).length * 2 > all.length;
}

const anyWord = (list: readonly string[]) =>
  `(?:${list.map((word) => (/^\p{Script=Latin}/u.test(word) ? `(?<!\\p{L})${word}(?!\\p{L})` : word)).join('|')})`;
/** Rounder numbers, which the rules do not read. */
const tens =
  'twenty thirty forty fifty zwanzig dreißig vierzig fünfzig vingt trente quarante cinquante veinte treinta cuarenta cincuenta'.split(
    ' ',
  );
const numbers = new RegExp(
  `[\\d零〇一二两兩三四五六七八九十]|${anyWord([...Object.keys(words.numbers), ...tens, ...words.noon, ...words.midnight])}`,
  'iu',
);
const partOfDay = new RegExp(
  anyWord([...words.morning, ...words.afternoon, ...words.evening]),
  'iu',
);
/** A date by its name. The rules look it up, and a model has to count. */
const exactDay = new RegExp(
  `${anyWord([...words.weekdays, ...words.months].flat())}|[\\d一二三四五六七八九十][号號]`,
  'iu',
);
const clock = (value: unknown) => {
  const [, hour, minute] = /^(\d{1,2}):([0-5]\d)$/.exec(String(value)) ?? [];
  return hour && Number(hour) < 24 ? `${hour.padStart(2, '0')}:${minute}` : undefined;
};
const half = (time: string) => `${(Number(time.slice(0, 2)) % 12) + time.slice(2)}`;

/** What the line says, from the model's answer and from what the rules read for certain. */
export function combine(
  line: string,
  context: SentenceContext,
  answer: Record<string, unknown>,
  read: Draft | undefined,
): Draft | undefined {
  const text = (key: string) => {
    const value = answer[key];
    return typeof value === 'string' && value.trim() && value !== 'none' ? value.trim() : undefined;
  };
  const rules: Partial<StopDraft> = read && read.form !== 'expense' ? read : {};
  const idOf = (name: unknown) => context.people.find((person) => person.name === name)?.id;

  const title = text('title');
  const name = title && isFrom(line, title) ? title : read?.title;
  if (!name && !rules.number) return read;

  const label = text('day');
  const picked = calendar(context).find((one) => one.label === label)?.day;
  const day = (exactDay.test(line) ? read?.day : undefined) ?? picked ?? read?.day;

  // Some models turn "in the evening" into an hour that nobody said.
  const vague = partOfDay.test(line) && !numbers.test(line);
  const said = vague ? undefined : clock(answer.time);
  // Both read half past two. The model knows better whether it is in the afternoon.
  const time =
    said && (!rules.time || half(said) === half(rules.time)) ? said : (rules.time ?? undefined);
  const end = clock(answer.endTime);
  const endTime = time && end && end > time && !vague ? end : undefined;

  const amount = answer.amount;
  const { currency } = read?.price ?? context;
  const price =
    read?.price ??
    (typeof amount === 'number' && amount > 0 && amount < 1e9
      ? { minor: Math.round(amount * 10 ** fractionDigits(currency)), currency }
      : undefined);
  const payer =
    (read?.form === 'expense' ? read.payer : undefined) ?? (price ? idOf(answer.payer) : undefined);

  const [me] = context.people;
  const named = (Array.isArray(answer.people) ? answer.people : []).flatMap((one) => {
    const id = plain(line).includes(plain(String(one))) ? idOf(one) : undefined;
    return id && id !== me?.id ? [id] : [];
  });
  const people =
    (read?.form === 'expense' ? read.sharedBy : rules.people) ??
    (me && named.length && !payer ? [me.id, ...new Set(named)] : undefined);

  const kind = kinds.find((one) => one === answer.kind) ?? rules.kind ?? 'activity';
  const booked = rules.status === 'booked';
  // Money without a plan was spent already, whatever it was for.
  const spent =
    kind === 'expense' || read?.form === 'expense' || payer || (!day && !time && kind !== 'stay');
  if (price && spent && !booked)
    return {
      form: 'expense',
      title: name ?? '',
      price,
      ...(day ? { day } : {}),
      ...(payer ? { payer } : {}),
      ...(people ? { sharedBy: people } : {}),
    };

  const nights =
    rules.nights ??
    (kind === 'stay' && Number.isInteger(answer.nights) && Number(answer.nights) > 0
      ? Math.min(Number(answer.nights), 99)
      : undefined);
  const spoken = text('place');
  const place = spoken && isFrom(line, spoken) ? spoken : rules.place;
  const given = text('number');
  const number =
    rules.number ??
    (given && /\d/.test(given) && plain(line).includes(plain(given)) ? given : undefined);
  const known: StopKind | undefined = kind === 'expense' ? rules.kind : kind;
  return {
    form: day || time || nights || number ? 'stop' : 'idea',
    title: name ?? '',
    kind: known ?? 'activity',
    ...(day ? { day } : {}),
    ...(time ? { time } : {}),
    ...(endTime ? { endTime } : {}),
    ...(nights ? { nights } : {}),
    ...(place ? { place } : {}),
    ...(number ? { number } : {}),
    ...(price ? { price } : {}),
    ...(people && people.length < context.people.length ? { people } : {}),
    ...(booked
      ? { status: 'booked' as const }
      : answer.maybe === true
        ? { status: 'maybe' as const }
        : {}),
  };
}

/**
 * Reads a line with whichever model the person or the server has. It takes a few seconds, so show
 * what `readSentence` found first. Gives `undefined` when no model could read it.
 */
export async function understand(
  ask: Understand,
  line: string,
  context: SentenceContext,
  read: Draft | undefined,
  signal?: AbortSignal,
): Promise<Draft | undefined> {
  if (!line.trim()) return undefined;
  const answer = await ask(question(line, context), signal);
  return answer && combine(line, context, answer, read);
}
