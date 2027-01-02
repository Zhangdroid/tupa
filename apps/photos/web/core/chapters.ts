import { distance } from '@tupa/app-web/world';
import type { Photo, Trip } from './model';

/** Photos that belong together: those of a trip, or what is left of a month. */
export interface Chapter {
  /** `trip:…`, `2026-12`, `2026` or `new`. */
  key: string;
  trip?: Trip;
  /** The first and the last day in it. */
  from: string;
  to: string;
  photos: Photo[];
}

/** Farther from every place of a trip, in kilometers, a photo was taken by someone who stayed away. */
const far = 1500;
const days = ({ from, to }: Trip) => Date.parse(to) - Date.parse(from);

/** The trip that a photo was taken on. A short one inside a long one says more. */
export function tripOf(photo: Photo, trips: readonly Trip[]): Trip | undefined {
  if (!photo.takenAt) return undefined;
  return trips
    .filter(({ from, to, places }) => {
      if (photo.day < from || photo.day > to) return false;
      const known = places.filter((place) => typeof place.latitude === 'number');
      return (
        !photo.place ||
        !known.length ||
        known.some(
          ({ latitude, longitude }) =>
            distance(photo.place!, { latitude: latitude!, longitude: longitude! }) < far,
        )
      );
    })
    .sort((a, b) => days(a) - days(b))[0];
}

/**
 * Sorts photos by themselves: each trip and each month is a chapter, the newest first. What was just
 * added stands on top for as long as this visit lasts, or old photos would vanish among the others.
 */
export function chaptersOf(
  photos: readonly Photo[],
  trips: readonly Trip[],
  fresh: ReadonlySet<string> = new Set(),
  /** A choice can leave one or two photos of each month, and most of the wall empty. Then a year is one. */
  isChoice = false,
): Chapter[] {
  const chapters = sort(photos, (photo) => {
    if (fresh.has(photo.id)) return { key: 'new' };
    const trip = tripOf(photo, trips);
    return trip ? { key: `trip:${trip.id}`, trip } : { key: photo.day.slice(0, 7) };
  });
  if (isChoice && chapters.length > 1 && photos.length < chapters.length * few)
    return sort(photos, ({ day }) => ({ key: day.slice(0, 4) }));
  return [
    ...chapters.filter(({ key }) => key === 'new'),
    ...chapters.filter(({ key }) => key !== 'new'),
  ];
}
/** With fewer in a chapter than this, most chapters fill no row. */
const few = 4;

function sort(
  photos: readonly Photo[],
  chapterOf: (photo: Photo) => { key: string; trip?: Trip },
): Chapter[] {
  const chapters = new Map<string, Chapter>();
  for (const photo of photos) {
    const { key, trip } = chapterOf(photo);
    const chapter = chapters.get(key);
    // They come newest first, so each one moves the beginning.
    if (chapter) {
      chapter.photos.push(photo);
      if (photo.day < chapter.from) chapter.from = photo.day;
    } else
      chapters.set(key, {
        key,
        ...(trip && { trip }),
        from: photo.day,
        to: photo.day,
        photos: [photo],
      });
  }
  return [...chapters.values()];
}

/** How many there are, and how many of them are videos. */
export interface Counted {
  count: number;
  films: number;
}
export const counted = (photos: readonly Photo[]): Counted => ({
  count: photos.length,
  films: photos.filter(({ isFilm }) => isFilm).length,
});

/** What the page says first, and the photo that it brings back. */
export interface Greeting {
  /** The trip that someone is on, or how much there is. */
  now: ({ trip: Trip } & Counted) | ({ since: string } & Counted);
  memory?: ({ kind: 'day' | 'week'; years: number; photo: Photo } & Counted) | Last;
}
interface Last extends Counted {
  kind: 'trip';
  trip: Trip;
  photo: Photo;
}

/** The one to show for all of them: a favorite, or else one that lies, which fills the card. */
const best = (photos: readonly Photo[]) =>
  photos.find(({ favorite, isFilm }) => favorite && !isFilm) ??
  photos.find(({ ratio, isFilm, caption }) => !isFilm && caption && (ratio ?? 1) > 1.2) ??
  photos.find(({ isFilm }) => !isFilm);

/** How many years ago a day was, when this one is at most `reach` days from its anniversary. */
function yearsAgo(day: string, today: string, reach: number) {
  const passed = Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);
  const years = Math.round(passed / 365.2425);
  if (years < 1) return undefined;
  const then = new Date(Date.parse(day));
  then.setUTCFullYear(then.getUTCFullYear() + years);
  return Math.abs(Date.parse(today) - then.getTime()) / 86_400_000 <= reach ? years : undefined;
}

/** `today` is a day such as 2026-12-21. Nothing is guessed: without a fact the sentence is shorter. */
export function greet(
  photos: readonly Photo[],
  trips: readonly Trip[],
  today: string,
  dayIn: (zone: string) => string = () => today,
): Greeting | undefined {
  const oldest = photos.at(-1);
  if (!oldest) return undefined;
  const on = trips
    .filter(({ from, to, timeZone }) => {
      const now = timeZone ? dayIn(timeZone) : today;
      return from <= now && now <= to;
    })
    .sort((a, b) => days(a) - days(b))
    .map((trip) => ({ trip, ...counted(photos.filter((one) => tripOf(one, trips) === trip)) }))
    .find(({ count }) => count > 0);
  const now = on ?? { ...counted(photos), since: oldest.day.slice(0, 4) };

  // The day itself, or else the days around it. Few people took a photo on this very day.
  for (const [kind, reach] of [
    ['day', 0],
    ['week', 3],
  ] as const) {
    const latest = photos.find(
      (one) => one.takenAt && !one.isFilm && yearsAgo(one.day, today, reach),
    );
    if (!latest) continue;
    const then = photos.filter(({ day, takenAt }) => takenAt && day === latest.day);
    const years = yearsAgo(latest.day, today, reach)!;
    return { now, memory: { kind, years, photo: best(then)!, ...counted(then) } };
  }
  const last = trips
    .filter(({ to }) => to < today)
    .sort((a, b) => (a.to < b.to ? 1 : -1))
    .flatMap((trip): Last[] => {
      const own = photos.filter((one) => tripOf(one, trips) === trip);
      const photo = best(own);
      return photo ? [{ kind: 'trip', trip, photo, ...counted(own) }] : [];
    })[0];
  return last ? { now, memory: last } : { now };
}
