/// <reference path="./formats.d.ts" />
import { isHeic } from './readable';

export interface Taken {
  takenAt?: string;
  location?: { lat: number; lng: number };
}
/** What a camera writes into a photo, as it stands there. */
export interface CameraNotes {
  DateTimeOriginal?: unknown;
  OffsetTimeOriginal?: unknown;
  GPSDateStamp?: unknown;
  GPSTimeStamp?: unknown;
  latitude?: unknown;
  longitude?: unknown;
}

const quarter = 15 * 60_000;
const pad = (value: number) => String(value).padStart(2, '0');

/** Minutes from UTC as `+05:30`. */
const offset = (minutes: number) => {
  const size = Math.abs(minutes);
  return `${minutes < 0 ? '-' : '+'}${pad(Math.floor(size / 60))}:${pad(size % 60)}`;
};

/** Cameras write the time on the wall and, if they know it, how far that is from UTC. */
export function takenFrom(notes: CameraNotes): Taken {
  const taken: Taken = {};
  const { latitude: lat, longitude: lng } = notes;
  // A camera that has not found its place yet writes 0, 0.
  if (typeof lat === 'number' && typeof lng === 'number' && (lat || lng))
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) taken.location = { lat, lng };
  const [, day, time] =
    /^(\d{4}:\d\d:\d\d) (\d\d:\d\d:\d\d)/.exec(String(notes.DateTimeOriginal)) ?? [];
  if (!day || !time) return taken;
  const wall = `${day.replaceAll(':', '-')}T${time}`;
  const asUtc = Date.parse(`${wall}Z`);
  if (Number.isNaN(asUtc)) return taken;
  const written = /^[+-]\d\d:\d\d$/.exec(String(notes.OffsetTimeOriginal))?.[0];
  taken.takenAt = written ? wall + written : (fromSatellites(notes, wall, asUtc) ?? here(wall));
  return taken;
}

/** The satellites know the time in UTC, which gives away the time zone of the place. */
function fromSatellites({ GPSDateStamp, GPSTimeStamp }: CameraNotes, wall: string, asUtc: number) {
  const day = /^\d{4}:\d\d:\d\d/.exec(String(GPSDateStamp))?.[0].replaceAll(':', '-');
  if (!day || !Array.isArray(GPSTimeStamp) || GPSTimeStamp.length !== 3) return;
  const [hours, minutes, seconds] = GPSTimeStamp.map(Number) as [number, number, number];
  const utc = Date.parse(`${day}T00:00:00Z`) + ((hours * 60 + minutes) * 60 + seconds) * 1000;
  const away = Math.round((asUtc - utc) / quarter) * 15;
  if (!(Math.abs(away) <= 14 * 60)) return;
  return wall + offset(away);
}

/** Without any sign, the photo was most likely taken where this person lives. */
const here = (wall: string) => wall + offset(-new Date(wall).getTimezoneOffset());

/** One part of a JPEG is never longer. */
const longest = 65_000;

/**
 * The notes inside HEIC, where they stand as one piece in the format of a small TIFF. They follow a
 * word or a length of zero, which never comes before the same letters inside the picture itself.
 */
export function notesIn(photo: ArrayBuffer) {
  const letters = new TextDecoder('latin1').decode(photo);
  const lead = /(?:Exif\0\0|\0{4})(?=II\*\0|MM\0\*)/.exec(letters);
  if (!lead) return;
  const from = lead.index + lead[0].length;
  return photo.slice(from, from + longest);
}

/** The same notes as a JPEG without a picture. */
function asJpeg(notes: ArrayBuffer) {
  const size = notes.byteLength + 8;
  const start = [0xff, 0xd8, 0xff, 0xe1, size >> 8, size & 255];
  return new Blob([new Uint8Array(start), 'Exif\0\0', notes, new Uint8Array([0xff, 0xd9])]);
}

/** When and where a photo was taken. Nothing for a screenshot or a file without these notes. */
export async function whenTaken(file: Blob): Promise<Taken> {
  try {
    const { parse } = await import('exifr/dist/lite.esm.mjs');
    const photo = await file.arrayBuffer();
    // The library knows HEIC too, but misses the notes of some encoders.
    const inside = isHeic(new Uint8Array(photo)) ? notesIn(photo) : undefined;
    const notes = await parse(inside ? await asJpeg(inside).arrayBuffer() : photo, {
      tiff: true,
      exif: true,
      gps: true,
      reviveValues: false,
    });
    return notes ? takenFrom(notes as CameraNotes) : {};
  } catch {
    return {};
  }
}
