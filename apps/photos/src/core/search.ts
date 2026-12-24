import type { Trip, Photo } from './model';

const fold = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’']/g, '').toLowerCase();

/** Every word has to be somewhere in what is known about a photo. */
export function find(
  photos: readonly Photo[],
  words: string,
  about: (photo: Photo) => readonly (string | undefined)[],
) {
  const asked = fold(words)
    .split(/[\s,，、]+/)
    .filter(Boolean);
  if (!asked.length) return [...photos];
  return photos.filter((photo) => {
    const known = fold(about(photo).filter(Boolean).join('\n'));
    return asked.every((word) => known.includes(word));
  });
}

/** The names that a trip gives its photos. */
export const namesOf = (trip: Trip | undefined) =>
  trip ? [trip.title, ...trip.places.map(({ name }) => name)] : [];
