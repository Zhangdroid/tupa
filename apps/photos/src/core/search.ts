import type { Trip } from './model';

const fold = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’']/g, '').toLowerCase();

/** What is known about a photo, or an album, ready to be compared. Each is put together once. */
export function known<T extends object>(about: (one: T) => readonly (string | undefined)[]) {
  const texts = new WeakMap<T, string>();
  return (one: T) => {
    let text = texts.get(one);
    if (text === undefined) texts.set(one, (text = fold(about(one).filter(Boolean).join('\n'))));
    return text;
  };
}

/** Every word has to be somewhere in what is known. */
export function find<T>(all: readonly T[], words: string, textOf: (one: T) => string) {
  const asked = fold(words)
    .split(/[\s,，、]+/)
    .filter(Boolean);
  if (!asked.length) return [...all];
  return all.filter((one) => {
    const text = textOf(one);
    return asked.every((word) => text.includes(word));
  });
}

/** The names that a trip gives its photos. */
export const namesOf = (trip: Trip | undefined) =>
  trip ? [trip.title, ...trip.places.map(({ name }) => name)] : [];
