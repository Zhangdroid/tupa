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
  let kind: NamedKind | undefined;

  // Without spaces between the words, each is cut out.
  rest = rest
    .replace(/(\d{4})\s*[年년]/, (_, found: string) => {
      year = Number(found);
      return ' ';
    })
    .replace(/(?<!\d)(1[0-2]|0?[1-9])\s*[月월]/, (_, found: string) => {
      month = Number(found) - 1;
      return ' ';
    });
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
  const left = words.filter((word) => {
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
  if (!kind && year === undefined && month === undefined) return;

  const during: NonNullable<Also['during']> = [];
  const add = (from: Date, to: Date) =>
    during.push({ from: from.toISOString(), to: to.toISOString() });
  if (month !== undefined) {
    const years =
      year === undefined
        ? Array.from({ length: back + ahead + 1 }, (_, at) => now.getFullYear() - back + at)
        : [year];
    for (const one of years) add(new Date(one, month, 1), new Date(one, month + 1, 1));
  } else if (year !== undefined) add(new Date(year, 0, 1), new Date(year + 1, 0, 1));

  const says: string[] = kind ? [kind.names[0]!] : [];
  if (during.length)
    says.push(
      new Intl.DateTimeFormat(language, {
        ...(month === undefined ? {} : { month: 'long' }),
        ...(year === undefined ? {} : { year: 'numeric' }),
      }).format(new Date(year ?? now.getFullYear(), month ?? 0, 1)),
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
