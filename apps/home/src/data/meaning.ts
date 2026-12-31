import type { InventoryQuery } from '@tupa/schemas/inventory';

type Also = NonNullable<InventoryQuery['also']>;

/** A kind of thing with everything that people call it, the name on the page first. */
export interface NamedKind {
  names: readonly string[];
  types: string[];
}

/** What typed words mean besides themselves. */
export interface Meaning {
  also: Also;
  /** The same for a person, such as `Photos` and `June 2026`. */
  says: string[];
}

/** Between "photos" and "June" they say nothing. */
const small = new Set(
  'in of from the for im in von aus vom de en del du des d’ au à le la の 的 의 에'.split(' '),
);

/** How far back something may lie, when only the month is named, and how far ahead a trip may be. */
const [back, ahead] = [60, 3];

const isEastern = (text: string) =>
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Hangul}]/u.test(text);

/** "photo" is as good as "photos", and "Foto" as "Fotos". */
const names = (name: string, word: string) =>
  name === word || (word.length > 2 && name.startsWith(word) && name.length - word.length <= 2);

function monthOf(word: string, language: string, isAlone: boolean) {
  const bare = word.replace(/\.$/, '');
  for (const locale of new Set([language, 'en']))
    for (let month = 0; month < 12; month++) {
      const day = new Date(Date.UTC(2026, month, 1));
      const name = (width: 'long' | 'short') =>
        new Intl.DateTimeFormat(locale, { month: width, timeZone: 'UTC' })
          .format(day)
          .toLowerCase()
          .replace(/\.$/, '');
      // Three letters alone are more often the start of a longer word.
      if (name('long') === bare || (!isAlone && name('short') === bare)) return month;
    }
  return undefined;
}

/** The start of a week, a month or a year that lies this many of them away. */
function startOf(unit: Unit, now: Date, away: number, language: string) {
  const [year, month, date] = [now.getFullYear(), now.getMonth(), now.getDate()];
  if (unit === 'year') return new Date(year + away, 0, 1);
  if (unit === 'month') return new Date(year, month + away, 1);
  if (unit === 'day') return new Date(year, month, date + away);
  // Weeks begin on Sunday in English here, and on Monday elsewhere.
  const since = (now.getDay() + (language.startsWith('en') ? 0 : 6)) % 7;
  return new Date(year, month, date - since + away * 7);
}
/** What people say beside the words that `Intl` knows. */
const spoken = [
  [/这个?(月|周)/, '本$1'],
  [/這個?(月|週)/, '本$1'],
  [/(上|本)个?星期/, '$1周'],
  [/(上|本)個?星期/, '$1週'],
] as const;
type Unit = 'day' | 'week' | 'month' | 'year';
const units: Unit[] = ['year', 'month', 'week', 'day'];

/** "Last year" and "yesterday", in the language of the page or in English. */
function relative(text: string, language: string, now: Date) {
  for (const locale of new Set([language, 'en'])) {
    const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    for (const unit of units)
      for (const away of [-1, 0]) {
        const alias =
          unit === 'week' && away === 0 && locale.startsWith('zh')
            ? ['这周', '這週', '本周', '本週'].find((word) => text.includes(word))
            : undefined;
        const name = alias ?? format.format(away, unit).toLowerCase();
        const at = text.indexOf(name);
        if (at < 0) continue;
        const [before = '', after = ''] = [text[at - 1], text[at + name.length]];
        if (!isEastern(name) && /\p{L}/u.test(before + after)) continue;
        return {
          name,
          from: startOf(unit, now, away, language),
          to: startOf(unit, now, away + 1, language),
          rest: `${text.slice(0, at)} ${text.slice(at + name.length)}`,
        };
      }
  }
  return undefined;
}

/**
 * "photos of June 2026" means a kind and a time. Nothing when the words are only words. The search
 * still finds the words themselves too, so a wrong guess hides nothing.
 */
export function meaningOf(
  text: string,
  kinds: readonly NamedKind[],
  language: string,
  now = new Date(),
): Meaning | undefined {
  let rest = text.normalize('NFKC').toLowerCase().trim();
  let year: number | undefined;
  let month: number | undefined;
  let day: number | undefined;
  let kind: NamedKind | undefined;

  for (const [said, name] of spoken) rest = rest.replace(said, name);
  const then = relative(rest, language, now);
  if (then) rest = then.rest;
  // Without spaces between the words, each is cut out.
  rest = rest
    .replace(
      /(?<!\d)((?:19|20)\d\d)[-/.](1[0-2]|0?[1-9])[-/.](3[01]|[12]\d|0?[1-9])(?!\d)/,
      (_, ...found: string[]) => {
        [year, month, day] = [Number(found[0]), Number(found[1]) - 1, Number(found[2])];
        return ' ';
      },
    )
    .replace(/(\d{4})\s*[年년]/, (_, found: string) => {
      year = Number(found);
      return ' ';
    })
    .replace(/(?<!\d)(1[0-2]|0?[1-9])\s*[月월]/, (_, found: string) => {
      month = Number(found) - 1;
      // Only now is a day the day of a month: 12月24日.
      return ' @';
    })
    .replace(/@\s*(3[01]|[12]\d|0?[1-9])\s*[日号號일]/, (_, found: string) => {
      day = Number(found);
      return ' ';
    })
    .replace('@', ' ');
  for (const one of kinds) {
    const found = one.names
      .map((name) => name.toLowerCase())
      .find((name) => {
        return isEastern(name) && rest.includes(name);
      });
    if (!found) continue;
    kind = one;
    rest = rest.replace(found, ' ');
    break;
  }

  const words = rest.split(/[\s,]+/).filter(Boolean);
  const isMonth = (word: string | undefined) =>
    word !== undefined && monthOf(word, language, false) !== undefined;
  const left = words.filter((word, at) => {
    // Dec 24, and 24 December.
    if (month === undefined || day === undefined)
      if (/^(3[01]|[12]\d|0?[1-9])\.?$/.test(word))
        if (isMonth(words[at - 1]) || isMonth(words[at + 1])) {
          day = Number.parseInt(word, 10);
          return false;
        }
    if (year === undefined && /^(19|20)\d\d$/.test(word)) {
      year = Number(word);
      return false;
    }
    const isAlone = words.length === 1;
    const named = month === undefined ? monthOf(word, language, isAlone) : undefined;
    if (named !== undefined) {
      month = named;
      return false;
    }
    const found = kind
      ? undefined
      : kinds.find((one) => one.names.some((name) => names(name.toLowerCase(), word)));
    if (found) kind = found;
    return !found;
  });
  if (!kind && !then && year === undefined && month === undefined) return;

  const during: NonNullable<Also['during']> = [];
  const add = (from: Date, to: Date) =>
    during.push({ from: from.toISOString(), to: to.toISOString() });
  if (then && month === undefined && year === undefined) add(then.from, then.to);
  else if (month !== undefined) {
    const years =
      year === undefined
        ? Array.from({ length: back + ahead + 1 }, (_, at) => now.getFullYear() - back + at)
        : [year];
    for (const one of years)
      if (day === undefined) add(new Date(one, month, 1), new Date(one, month + 1, 1));
      // Not every year has a 29 February.
      else if (new Date(one, month, day).getMonth() === month)
        add(new Date(one, month, day), new Date(one, month, day + 1));
  } else if (year !== undefined) add(new Date(year, 0, 1), new Date(year + 1, 0, 1));

  const says: string[] = kind ? [kind.names[0]!] : [];
  if (then && month === undefined && year === undefined) says.push(then.name);
  else if (during.length)
    says.push(
      new Intl.DateTimeFormat(language, {
        ...(month === undefined ? {} : { month: 'long' }),
        ...(day === undefined ? {} : { day: 'numeric' }),
        ...(year === undefined ? {} : { year: 'numeric' }),
      }).format(new Date(year ?? now.getFullYear(), month ?? 0, day ?? 1)),
    );
  const q = left.filter((word) => !small.has(word)).join(' ');
  return {
    also: {
      ...(kind ? { types: kind.types } : {}),
      ...(during.length ? { during } : {}),
      ...(q && { q }),
    },
    says,
  };
}
