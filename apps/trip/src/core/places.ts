import type { SceneName } from '@tupa/scenes';
import table from '../../shared/places.json';

export interface PlaceGuess {
  timeZone: string;
  currency: string;
  scene: SceneName;
}

/**
 * The names people type for each place. The first match in the text wins, so cities that differ
 * from the rest of their country come first. The iOS app reads the same file.
 */
const phrases = table.map(({ timeZone, currency, scene, chinese, latin }) => ({
  guess: { timeZone, currency, scene: scene as SceneName },
  chinese,
  // Names of several words are one phrase in this text.
  latin: ` ${latin} `,
}));

/** What the destination says about local time, money and the picture. Works without a connection. */
export function guessPlace(text: string): PlaceGuess | undefined {
  const value = text.trim().toLowerCase();
  if (value.length < 2) return undefined;
  for (const { guess, chinese, latin } of phrases) {
    if (chinese.some((name) => value.includes(name))) return guess;
    // Compare whole phrases between commas, then single words of four letters or more.
    const parts = value.split(/[,，、·]/).map((part) => part.trim());
    if (parts.some((part) => part.length > 3 && latin.includes(` ${part} `))) return guess;
  }
  const words = value.split(/[^\p{L}]+/u).filter((word) => word.length > 3 && !vague.has(word));
  return phrases.find(({ latin }) => words.some((word) => latin.includes(` ${word} `)))?.guess;
}
/**
 * "京都、奈良、大阪" and "Kyoto, Nara, Osaka" are three places, as the example in the field says.
 * "Kyoto, Japan" and "Portland, Oregon" are one, so commas divide only a longer list that does not
 * end with a country.
 */
export function placesIn(text: string, locale: string): string[] {
  const split = (by: RegExp) => [
    ...new Set(
      text
        .split(by)
        .map((name) => name.trim())
        .filter(Boolean),
    ),
  ];
  const parts = split(/[、，,;；]/);
  const last = parts.at(-1) ?? '';
  const isWhole = /^\p{Script=Latin}{1,3}$/u.test(last) || isCountry(last, locale);
  const enough = /[，;；]/.test(text) ? 2 : 3;
  return isWhole || parts.length < enough ? split(/、/) : parts;
}
function isCountry(name: string, locale: string) {
  const names = [locale, 'en'].map((one) => new Intl.DisplayNames(one, { type: 'region' }));
  const wanted = name.toLowerCase();
  // The codes of all countries are two letters, so they can be tried one by one.
  for (let first = 65; first < 91; first++)
    for (let second = 65; second < 91; second++) {
      const code = String.fromCharCode(first, second);
      if (names.some((one) => one.of(code)?.toLowerCase() === wanted)) return true;
    }
  return false;
}

/** Words that are in several place names. */
const vague = new Set([
  'united',
  'south',
  'york',
  'cape',
  'town',
  'states',
  'lake',
  'city',
  'kingdom',
]);

export const zones = () => Intl.supportedValuesOf('timeZone');
export const isZone = (value: string) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return value.length > 0;
  } catch {
    return false;
  }
};
export const isCurrency = (value: string) =>
  Intl.supportedValuesOf('currency').includes(value.toUpperCase());
