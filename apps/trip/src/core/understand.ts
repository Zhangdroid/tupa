import type { Understand } from '@tupa/assistant';
import asking from '../../shared/understand.json';
import words from '../../shared/words.json';
import type { StopKind } from './model';
import { fractionDigits } from './money';
import type { Draft, SentenceContext, StopDraft } from './sentence';
import { addDays } from './time';

// `readSentence` fills the form at once, offline. A model then reads the same line and knows more
// ways to say things. This file asks it, and trusts only what the line really says.
// `shared/Core/Understand.swift` does the same with the same words.

const kinds = ['activity', 'meal', 'stay', 'flight', 'train', 'transport', 'expense'] as const;
/** A model reads a longer list worse, and few trips are longer. */
const mostDays = 40;

const weekday = (day: string, locale: string) =>
  new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(new Date(day));

/** Names every day that a line can mean, so the model picks one and never counts by itself. */
const { days: called, feasts } = asking as {
  days: typeof asking.days;
  feasts: Record<string, string>;
};
function calendar({ today, startDay, endDay }: SentenceContext) {
  const names = new Map<string, string[]>();
  const add = (day: string, ...more: string[]) =>
    names.set(day, [...(names.get(day) ?? []), ...more]);
  add(addDays(today, -1), called.yesterday);
  add(today, called.today);
  add(addDays(today, 1), called.tomorrow);
  add(addDays(today, 2), called.dayAfter);
  const trip: string[] = [];
  if (startDay)
    for (let day = startDay; day <= (endDay ?? startDay) && trip.length < mostDays;) {
      trip.push(day);
      day = addDays(day, 1);
    }
  else for (let after = 3; after < 14; after++) add(addDays(today, after));
  trip.forEach((day, index) => {
    add(day, called.trip.replaceAll('{n}', String(index + 1)));
    if (index === 0) add(day, called.first);
    if (day === endDay) add(day, called.last);
    if (index > 0 && addDays(day, 1) === endDay) add(day, called.beforeLast);
  });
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
    kind: 'activity',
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
  const said: Record<string, string> = {
    '{days}': days.map(({ label, names }) => `"${label}": ${names}`).join('\n'),
    '{names}': JSON.stringify(names),
    '{me}': JSON.stringify(me),
  };
  return {
    text: line,
    instructions: asking.instructions.join('\n').replace(/\{\w+\}/g, (gap) => said[gap] ?? gap),
    schema: {
      type: 'object',
      properties,
      required: Object.keys(properties),
      additionalProperties: false,
    },
    examples: asking.examples.map(({ alone, together, other: field, onFirstDay, value }) => ({
      text: other && together ? together.replace('{other}', () => other) : alone,
      value: {
        ...nothing,
        ...value,
        ...(onFirstDay ? { day: first } : {}),
        ...(other && field ? { [field]: field === 'people' ? [other] : other } : {}),
      },
    })),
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
/** With the rounder numbers, which the rules do not read. */
const numbers = new RegExp(
  `[\\d零〇一二两兩三四五六七八九十]|${anyWord([...Object.keys(words.numbers), ...asking.tens, ...words.noon, ...words.midnight])}`,
  'iu',
);
/** Numbers that count days, not hours: the third day, two nights, the 26th. */
const countedDays =
  /第?[\d零〇一二两兩三四五六七八九十]+\s*[个個]?\s*(?:天|日目|日|晚|月|号|號)|第[\d一二三四五六七八九十]+[个個]?/gu;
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
  // The list takes the words as they are.
  if (read?.form === 'task') return read;
  const text = (key: string) => {
    const value = answer[key];
    const said = typeof value === 'string' ? value.trim() : '';
    // Some models write the word where the field should be empty.
    return said && !['none', 'null'].includes(said) ? said : undefined;
  };
  const rules: Partial<StopDraft> = read && read.form !== 'expense' ? read : {};
  const idOf = (name: unknown) => context.people.find((person) => person.name === name)?.id;

  // The rules know a booking by its code, and a model puts it anywhere.
  const { code } = rules;
  const isCode = (text: string | undefined) => Boolean(code && text?.includes(code));

  const title = text('title');
  const name = title && isFrom(line, title) && !isCode(title) ? title : read?.title;
  if (!name && !rules.number) return read;

  const label = text('day');
  const picked = calendar(context).find((one) => one.label === label)?.day;
  const day = (exactDay.test(line) ? read?.day : undefined) ?? picked ?? read?.day;

  // Some models turn "in the evening" or "after the zoo" into an hour that nobody said.
  const vague =
    !numbers.test(line.replace(countedDays, ' ')) &&
    (partOfDay.test(line) || /\p{Script=Han}/u.test(line));
  const said = vague ? undefined : clock(answer.time);
  // Both read half past two. The model knows better whether it is in the afternoon.
  const time =
    said && (!rules.time || half(said) === half(rules.time)) ? said : (rules.time ?? undefined);
  const end = clock(answer.endTime);
  const endTime =
    time && end && end > time && !vague ? end : time === rules.time ? rules.endTime : undefined;

  const amount = answer.amount;
  const { currency } = read?.price ?? context;
  const price =
    read?.price ??
    (typeof amount === 'number' &&
    !isCode(String(amount)) &&
    numbers.test(line) &&
    amount > 0 &&
    amount < 1e9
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
  const place = spoken && isFrom(line, spoken) && !isCode(spoken) ? spoken : rules.place;
  const given = text('number');
  const number =
    rules.number ??
    (given && !isCode(given) && /\d/.test(given) && plain(line).includes(plain(given))
      ? given
      : undefined);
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
    ...(code ? { code } : {}),
    ...(price ? { price } : {}),
    ...(people && people.length < context.people.length ? { people } : {}),
    ...(booked
      ? { status: 'booked' as const }
      : answer.maybe === true || rules.status === 'maybe'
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
