// Quick capture: one typed or spoken sentence becomes a draft expense, plan or
// idea. An on-device model (Apple Foundation Models on iPhone) fills the small
// flat `CaptureDraft`; `resolveCapture` then turns it into the same `Expense`
// or `Item` that assistant imports use, against the current trip: names
// matched to members, the split and currency filled in, relative dates
// resolved in the trip's time zone. Nothing is saved until the user confirms
// the result, so every guess comes back as a warning the review card can show.

import { z } from 'zod';

import { EXPENSE_CATEGORIES, ExpenseSchema, type Expense, type Share } from './expense';
import { ITEM_KINDS, TIMES_OF_DAY, type Item } from './itinerary';
import { addDays, isLocalDate } from './time';
import type { Result } from './validate';

export const CAPTURE_DAYS = [
  'today',
  'tonight',
  'tomorrow',
  'yesterday',
  'day_after_tomorrow',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;

/**
 * What the on-device model fills. Flat, small and forgiving: values are kept
 * as the sentence says them (currency "euros", payer "Mia") and resolved in
 * code, so the model never needs the trip's data in its context.
 */
export const CaptureDraftSchema = z.strictObject({
  type: z
    .enum(['expense', 'plan', 'idea'])
    .describe(
      '"expense" for money spent, "plan" for something on a given day, "idea" for something with no day.',
    ),
  title: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .describe("A few words in the sentence's language, without the amount, date or people."),
  amount: z.number().positive().max(1e9).optional().describe('The number only.'),
  currency: z
    .string()
    .trim()
    .min(1)
    .max(16)
    .optional()
    .describe('As written: "€", "euros", "USD", "元".'),
  day: z.enum(CAPTURE_DAYS).optional().describe('A relative day, if said.'),
  date: z
    .string()
    .regex(/^(?:\d{4}-)?\d{2}-\d{2}$/)
    .optional()
    .describe('A calendar date, if said: YYYY-MM-DD, or MM-DD without a year.'),
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional()
    .describe('An exact time, if said: HH:MM, 24-hour.'),
  timeOfDay: z.enum(TIMES_OF_DAY).optional(),
  place: z.string().trim().min(1).max(200).optional().describe('Where, as written.'),
  payer: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .describe('Who paid, as written; "me" if the speaker paid.'),
  people: z
    .array(z.string().trim().min(1).max(100))
    .max(20)
    .optional()
    .describe('Other people named as sharing or joining, as written.'),
  category: z.enum(EXPENSE_CATEGORIES).optional(),
  itemKind: z.enum(ITEM_KINDS).optional().describe('For plans and ideas.'),
});

export type CaptureDraft = z.output<typeof CaptureDraftSchema>;

/**
 * Instructions for the on-device model, which also gets the JSON Schema of
 * `CaptureDraftSchema` (or the Swift `@Generable` type that mirrors it) and
 * the sentence. Short on purpose: the context window is about 4K tokens.
 */
export const CAPTURE_INSTRUCTIONS = `You turn one sentence about a trip into a draft. Fill only what the sentence says; leave everything else out.
type: "expense" when money was spent, "plan" for something to do on a given day, "idea" for something to do with no day.
title: a few words in the sentence's language, without the amount, the date or the people.
amount: the number only. currency: exactly as written, such as "€", "euros", "USD" or "元".
day, date, time, timeOfDay: only when said. "tonight" is day "tonight"; "this morning" is day "today" with timeOfDay "morning".
payer: who paid, as written; "me" when the speaker paid. people: everyone else named as sharing the cost or joining, as written.
category and itemKind: the closest choice.`;

/** A member of the trip, as the review card knows them. */
export interface CaptureMember {
  name: string;
  /** Other names the user might say, such as a nickname. */
  aliases?: readonly string[] | undefined;
}

export interface CaptureContext {
  /** Everyone on the trip, the user included. */
  members: readonly CaptureMember[];
  /** The user's own member name. */
  me: string;
  /** The current instant. */
  now: Date;
  /** IANA zone for "today": the trip's destination, else the device's. */
  timeZone: string;
  /** The trip's main currency, if set. */
  currency?: string | undefined;
  /** The device locale, for the currency when the trip has none, e.g. "zh-TW". */
  locale?: string | undefined;
  /** The trip's dates, if set, to flag dates outside them. */
  trip?: { start?: string | undefined; end?: string | undefined } | undefined;
}

/** Something the user should check. The app words it; core never shows text. */
export type CaptureWarning =
  | { code: 'unknown-person'; field: 'payer' | 'split'; name: string }
  | { code: 'ambiguous-person'; field: 'payer' | 'split'; name: string; candidates: string[] }
  | { code: 'currency-ambiguous'; said: string; currency: string }
  | { code: 'currency-unknown'; said: string; currency: string }
  | { code: 'currency-assumed'; currency: string }
  | { code: 'amount-missing' }
  | { code: 'date-outside-trip'; date: string }
  | { code: 'no-day'; title: string };

/** An expense that may still lack its amount, which the user fills in on review. */
export type ExpenseDraft = Omit<Expense, 'amount'> & { amount?: number | undefined };

/** What the review card shows. */
export type CaptureResult =
  | { type: 'expense'; expense: ExpenseDraft; warnings: CaptureWarning[] }
  | { type: 'item'; item: Item; idea: boolean; warnings: CaptureWarning[] };

/** Resolves a draft from the on-device model against the current trip. */
export function resolveCapture(draft: CaptureDraft, context: CaptureContext): CaptureResult {
  const warnings: CaptureWarning[] = [];
  const today = dateInZone(context.now, context.timeZone);
  const when = resolveWhen(draft, today, context, draft.type === 'expense' ? 'past' : 'future');
  if (when.date !== undefined && outsideTrip(when.date, context)) {
    warnings.push({ code: 'date-outside-trip', date: when.date });
  }
  const money =
    draft.amount === undefined && draft.currency === undefined
      ? undefined
      : resolveCurrency(draft.currency, context, warnings);

  if (draft.type === 'expense') {
    const me = memberName(context.me, context);
    const payer =
      draft.payer === undefined ? me : resolvePerson(draft.payer, 'payer', context, warnings);
    const named = (draft.people ?? []).map((name) =>
      resolvePerson(name, 'split', context, warnings),
    );
    const sharing = named.length === 0 ? context.members.map((m) => m.name) : [payer, ...named];
    const split: Share[] = unique(sharing).map((name) => ({ name }));
    if (draft.amount === undefined) warnings.push({ code: 'amount-missing' });
    const expense: ExpenseDraft = compact({
      title: draft.title,
      amount: draft.amount,
      currency: money ?? resolveCurrency(undefined, context, warnings),
      date: when.date ?? today,
      time: draft.time,
      category: draft.category,
      merchant: draft.place,
      paidBy: payer,
      split,
    });
    return { type: 'expense', expense, warnings };
  }

  const dated = draft.type === 'plan' && when.date !== undefined;
  if (draft.type === 'plan' && !dated) warnings.push({ code: 'no-day', title: draft.title });
  const timeOfDay = draft.time === undefined ? (draft.timeOfDay ?? when.timeOfDay) : undefined;
  const item: Item = compact({
    kind: draft.itemKind ?? 'activity',
    title: draft.title,
    start: dated ? (draft.time ? `${when.date}T${draft.time}` : when.date) : undefined,
    timeOfDay,
    status: dated ? ('planned' as const) : undefined,
    place: draft.place === undefined ? undefined : { name: draft.place },
    price:
      draft.amount === undefined || money === undefined
        ? undefined
        : { amount: draft.amount, currency: money },
  });
  return { type: 'item', item, idea: !dated, warnings };
}

/** Checks a reviewed expense draft; the review card saves only on `ok`. */
export function finishExpense(draft: ExpenseDraft): Result<Expense> {
  const parsed = ExpenseSchema.safeParse(draft);
  if (parsed.success) return { ok: true, value: parsed.data };
  return {
    ok: false,
    code: 'invalid',
    message: 'The expense is not complete.',
    issues: parsed.error.issues.map((issue) => ({
      path: issue.path.map(String).join('.'),
      message: issue.message,
    })),
  };
}

// --- People ---------------------------------------------------------------

/** Words for "me" in the supported languages. */
const SELF = new Set([
  'me',
  'i',
  'myself',
  'self',
  '我',
  '我自己',
  '自己',
  '本人',
  '私',
  '僕',
  '俺',
  '自分',
  '나',
  '저',
  '내가',
  '제가',
  'moi',
  'ich',
  'mich',
  'yo',
  'mí',
]);

/** One CJK character is already a name, such as the surname 王. */
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;

function fold(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s·・.]+/g, '');
}

function memberName(me: string, context: CaptureContext): string {
  return context.members.find((m) => fold(m.name) === fold(me))?.name ?? me;
}

/**
 * Matches a spoken name to a member: the whole name or an alias first, then
 * a single word of the name ("Mia" for "Mia Chen"), then a prefix, which
 * covers names written without spaces ("小林" for "小林 さくら") and a
 * surname alone ("王" for "王芳").
 */
function resolvePerson(
  said: string,
  field: 'payer' | 'split',
  context: CaptureContext,
  warnings: CaptureWarning[],
): string {
  const key = fold(said);
  if (SELF.has(key)) return memberName(context.me, context);
  const names = (m: CaptureMember) => [m.name, ...(m.aliases ?? [])];
  const tiers: ((m: CaptureMember) => boolean)[] = [
    (m) => names(m).some((n) => fold(n) === key),
    (m) => names(m).some((n) => n.split(/\s+/).some((word) => fold(word) === key)),
    (m) => (key.length >= 2 || CJK.test(key)) && names(m).some((n) => fold(n).startsWith(key)),
  ];
  for (const matches of tiers) {
    const found = context.members.filter(matches);
    if (found.length === 1) return found[0]!.name;
    if (found.length > 1) {
      warnings.push({
        code: 'ambiguous-person',
        field,
        name: said,
        candidates: found.map((m) => m.name),
      });
      return said;
    }
  }
  warnings.push({ code: 'unknown-person', field, name: said });
  return said;
}

function unique(names: readonly string[]): string[] {
  const seen = new Set<string>();
  return names.filter((name) => {
    const key = fold(name);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// --- Money ----------------------------------------------------------------

const DOLLARS = ['USD', 'CAD', 'AUD', 'NZD', 'SGD', 'HKD', 'TWD', 'MXN'];
const YUAN = ['CNY', 'TWD', 'HKD', 'MOP'];

/** Words and symbols for a currency. `null` marks a word several currencies share. */
const CURRENCY_WORDS: Record<string, string | null> = {
  '€': 'EUR',
  euro: 'EUR',
  euros: 'EUR',
  欧元: 'EUR',
  歐元: 'EUR',
  ユーロ: 'EUR',
  유로: 'EUR',
  '£': 'GBP',
  pound: 'GBP',
  pounds: 'GBP',
  quid: 'GBP',
  英镑: 'GBP',
  英鎊: 'GBP',
  ポンド: 'GBP',
  파운드: 'GBP',
  yen: 'JPY',
  円: 'JPY',
  日元: 'JPY',
  日圓: 'JPY',
  日幣: 'JPY',
  엔: 'JPY',
  '₩': 'KRW',
  won: 'KRW',
  원: 'KRW',
  韩元: 'KRW',
  韓元: 'KRW',
  ウォン: 'KRW',
  yuan: 'CNY',
  rmb: 'CNY',
  人民币: 'CNY',
  人民幣: 'CNY',
  美元: 'USD',
  美金: 'USD',
  usdollar: 'USD',
  us$: 'USD',
  nt$: 'TWD',
  新台币: 'TWD',
  新台幣: 'TWD',
  台币: 'TWD',
  台幣: 'TWD',
  hk$: 'HKD',
  港币: 'HKD',
  港幣: 'HKD',
  a$: 'AUD',
  au$: 'AUD',
  c$: 'CAD',
  ca$: 'CAD',
  '฿': 'THB',
  baht: 'THB',
  泰铢: 'THB',
  泰銖: 'THB',
  $: null,
  dollar: null,
  dollars: null,
  bucks: null,
  ドル: null,
  달러: null,
  '¥': null,
  '￥': null,
  元: null,
  块: null,
  塊: null,
  圓: null,
};

function resolveCurrency(
  said: string | undefined,
  context: CaptureContext,
  warnings: CaptureWarning[],
): string {
  const trip = context.currency?.toUpperCase();
  if (said === undefined) {
    if (trip) return trip;
    const local = localeCurrency(context.locale);
    warnings.push({ code: 'currency-assumed', currency: local });
    return local;
  }
  const key = fold(said);
  if (/^[a-z]{3}$/.test(key) && !(key in CURRENCY_WORDS)) return key.toUpperCase();
  const known = CURRENCY_WORDS[key];
  if (known) return known;
  if (known === null) {
    const family = ['$', 'dollar', 'dollars', 'bucks', 'ドル', '달러'].includes(key)
      ? DOLLARS
      : key === '¥' || key === '￥'
        ? ['JPY', 'CNY']
        : YUAN;
    if (trip && family.includes(trip)) return trip;
    const local = localeCurrency(context.locale);
    const guess = family.includes(local) ? local : family[0]!;
    warnings.push({ code: 'currency-ambiguous', said, currency: guess });
    return guess;
  }
  const fallback = trip ?? localeCurrency(context.locale);
  warnings.push({ code: 'currency-unknown', said, currency: fallback });
  return fallback;
}

const LANGUAGE_REGION: Record<string, string> = {
  en: 'US',
  zh: 'CN',
  ja: 'JP',
  ko: 'KR',
  fr: 'FR',
  de: 'DE',
  es: 'ES',
};

const REGION_CURRENCY: Record<string, string> = {
  US: 'USD',
  GB: 'GBP',
  CA: 'CAD',
  AU: 'AUD',
  NZ: 'NZD',
  IE: 'EUR',
  FR: 'EUR',
  DE: 'EUR',
  ES: 'EUR',
  IT: 'EUR',
  NL: 'EUR',
  BE: 'EUR',
  AT: 'EUR',
  PT: 'EUR',
  FI: 'EUR',
  GR: 'EUR',
  LU: 'EUR',
  CH: 'CHF',
  CN: 'CNY',
  TW: 'TWD',
  HK: 'HKD',
  MO: 'MOP',
  SG: 'SGD',
  JP: 'JPY',
  KR: 'KRW',
  MX: 'MXN',
  IN: 'INR',
  TH: 'THB',
};

/** The currency of the locale's region, e.g. "zh-TW" or "zh-Hant" → TWD. Defaults to USD. */
export function localeCurrency(locale: string | undefined): string {
  const parts = (locale ?? 'en').split(/[-_]/);
  const language = parts[0]!.toLowerCase();
  let region = parts
    .slice(1)
    .find((part) => /^[A-Za-z]{2}$/.test(part))
    ?.toUpperCase();
  if (region === undefined && language === 'zh' && parts.some((p) => /^hant$/i.test(p))) {
    region = 'TW';
  }
  return REGION_CURRENCY[region ?? LANGUAGE_REGION[language] ?? 'US'] ?? 'USD';
}

// --- Dates ----------------------------------------------------------------

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** The calendar date at `now` in `timeZone`, as YYYY-MM-DD. */
export function dateInZone(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/**
 * The date a draft means. A weekday means the next one for plans and the
 * last one for expenses, today included either way. A date without a year
 * takes the trip's year when that puts it inside the trip.
 */
function resolveWhen(
  draft: CaptureDraft,
  today: string,
  context: CaptureContext,
  direction: 'past' | 'future',
): { date?: string; timeOfDay?: Item['timeOfDay'] } {
  if (draft.date !== undefined) {
    if (draft.date.length === 10) return isLocalDate(draft.date) ? { date: draft.date } : {};
    const years = new Set(
      [context.trip?.start, context.trip?.end, today].map((d) => d?.slice(0, 4)),
    );
    const candidates = [...years]
      .filter((y): y is string => y !== undefined)
      .map((year) => `${year}-${draft.date}`)
      .filter(isLocalDate);
    const date = candidates.find((d) => !outsideTrip(d, context)) ?? candidates.at(-1);
    return date === undefined ? {} : { date };
  }
  switch (draft.day) {
    case undefined:
      return {};
    case 'today':
      return { date: today };
    case 'tonight':
      return { date: today, timeOfDay: 'evening' };
    case 'tomorrow':
      return { date: addDays(today, 1) };
    case 'day_after_tomorrow':
      return { date: addDays(today, 2) };
    case 'yesterday':
      return { date: addDays(today, -1) };
    default: {
      const target = WEEKDAYS.indexOf(draft.day);
      const current = new Date(`${today}T00:00Z`).getUTCDay();
      const ahead = (target - current + 7) % 7;
      return { date: addDays(today, direction === 'future' ? ahead : ahead === 0 ? 0 : ahead - 7) };
    }
  }
}

function outsideTrip(date: string, context: CaptureContext): boolean {
  const { start, end } = context.trip ?? {};
  return (start !== undefined && date < start) || (end !== undefined && date > end);
}

/** Drops keys whose value is `undefined`. */
function compact<T extends object>(value: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) if (entry !== undefined) out[key] = entry;
  return out as T;
}

/** `CaptureDraftSchema` as JSON Schema, for models that take one. */
export function captureJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(CaptureDraftSchema, { io: 'output' }) as Record<string, unknown>;
}
