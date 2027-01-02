import type { CloudRecord } from '@tupa/schemas';
import { readView, type View } from '@tupa/app-web/photo/view';
import type { Point } from '@tupa/app-web/world';

/** Photos are the same records that `/data` shows and other apps read, so there is no type of our own. */
export const directory = 'tupa.photo';
export const film = 'tupa.video';
export const tripType = 'tupa.trip';
/** An album is an ordinary collection, and each photo in it is one link. */
export const albumType = 'tupa.collection';
export const linkType = 'tupa.relation';

export interface Photo {
  id: string;
  zoneId: string;
  /** The file, by its hash. */
  assetId: string;
  isFilm: boolean;
  mime?: string;
  /** What someone wrote below it. The name of a file is none. */
  caption: string;
  /** The day on the wall where it was taken, such as 2026-12-21. */
  day: string;
  /** The clock there, such as 16:20. Empty when nobody knows when it was taken. */
  time: string;
  takenAt?: string | undefined;
  /** What the order goes by. */
  order: string;
  place?: Point | undefined;
  favorite: boolean;
  /** Width over height, where the record says it. */
  ratio?: number | undefined;
  /** How it is turned and cut. The file stays as it was. */
  view?: View | undefined;
  /** Seconds. */
  duration?: number | undefined;
  sample: boolean;
}
export interface Trip {
  id: string;
  title: string;
  from: string;
  to: string;
  /** Of the place. The days of a trip change when they change there. */
  timeZone?: string | undefined;
  places: { name: string; latitude?: number | undefined; longitude?: number | undefined }[];
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const positive = (value: unknown) => (typeof value === 'number' && value > 0 ? value : undefined);
const fields = (value: unknown) => (value && typeof value === 'object' ? value : {});

/** Such as IMG_2034.HEIC, which says nothing about the picture. */
const isFileName = (name: string) => /\.[a-z0-9]{2,5}$/i.test(name.trim());
const wall = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d)/;

function readPhoto({ id, zoneId, type, payload, createdAt }: CloudRecord): Photo | undefined {
  const { assetId, title, location, width, height } = payload;
  if (typeof assetId !== 'string') return undefined;
  const takenAt = text(payload.takenAt) || text(payload.occurredAt) || undefined;
  // The day it was kept stands in for the day it was taken.
  const [, day, time = ''] = wall.exec(takenAt ?? '') ?? [undefined, createdAt.slice(0, 10)];
  const { lat, lng } = fields(location) as { lat?: unknown; lng?: unknown };
  const [w, h] = [positive(width), positive(height)];
  const view = type === film ? undefined : readView(payload.view);
  return {
    ...{ id, zoneId, assetId, day: day!, time, takenAt },
    isFilm: type === film,
    ...(type === film && typeof payload.mime === 'string' ? { mime: payload.mime } : {}),
    caption: isFileName(text(title)) ? '' : text(title).trim(),
    order: `${day}T${time || createdAt.slice(11, 16)} ${id}`,
    place:
      typeof lat === 'number' && typeof lng === 'number'
        ? { latitude: lat, longitude: lng }
        : undefined,
    favorite: payload.favorite === true,
    ratio: view?.ratio ?? (w && h ? w / h : undefined),
    ...(view && { view }),
    duration: positive(payload.duration),
    sample: payload.sample === true,
  };
}

/** The newest first. */
export const readPhotos = (records: readonly CloudRecord[]) =>
  records
    .filter(({ type }) => type === directory || type === film)
    .flatMap((record) => readPhoto(record) ?? [])
    .sort((a, b) => (a.order < b.order ? 1 : -1));

/** The trips with days. The others can't say which photos are theirs. */
export const readTrips = (records: readonly CloudRecord[]): Trip[] =>
  records
    .filter(({ type }) => type === tripType)
    .flatMap(({ id, payload }) => {
      const details = fields(payload.tripV1) as {
        startDay?: unknown;
        endDay?: unknown;
        destinations?: unknown;
        timeZone?: unknown;
      };
      const from = text(details.startDay);
      if (!from) return [];
      const places = Array.isArray(details.destinations)
        ? (details.destinations as Trip['places'])
        : [];
      const timeZone = text(details.timeZone) || undefined;
      const to = text(details.endDay) || from;
      return [{ id, title: text(payload.title), from, to, timeZone, places }];
    });
