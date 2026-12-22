import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vite-plus/test';
import { isHeic } from './readable';
import { notesIn, takenFrom, whenTaken } from './taken';

const wall = { DateTimeOriginal: '2026:08:04 18:05:09' };

describe('when and where a photo was taken', () => {
  it('takes the time zone that the camera wrote down', () => {
    expect(takenFrom({ ...wall, OffsetTimeOriginal: '+09:00' })).toEqual({
      takenAt: '2026-08-04T18:05:09+09:00',
    });
  });
  it('works it out from the time of the satellites', () => {
    const gps = (GPSDateStamp: string, ...GPSTimeStamp: number[]) =>
      takenFrom({ ...wall, GPSDateStamp, GPSTimeStamp }).takenAt;
    expect(gps('2026:08:04', 12, 35, 2)).toBe('2026-08-04T18:05:09+05:30');
    // The day in UTC is already the next one.
    expect(gps('2026:08:05', 1, 5, 7)).toBe('2026-08-04T18:05:09-07:00');
  });
  it('falls back to the time here, and to nothing', () => {
    const { takenAt } = takenFrom(wall);
    expect(takenAt).toMatch(/^2026-08-04T18:05:09[+-]\d\d:\d\d$/);
    expect(Date.parse(takenAt!)).toBe(new Date('2026-08-04T18:05:09').getTime());
    expect(takenFrom({ DateTimeOriginal: '0000:00:00 00:00:00' })).toEqual({});
    expect(takenFrom({})).toEqual({});
  });
  it('leaves out a place that the camera did not know', () => {
    expect(takenFrom({ latitude: 35.01, longitude: 135.77 }).location).toEqual({
      lat: 35.01,
      lng: 135.77,
    });
    expect(takenFrom({ latitude: 0, longitude: 0 }).location).toBeUndefined();
    expect(takenFrom({ latitude: Number.NaN, longitude: 3 }).location).toBeUndefined();
  });
});

it('tells a photo of an iPhone by its first bytes', () => {
  const head = (brand: string) => new TextEncoder().encode(`\0\0\0\x18ftyp${brand}`);
  expect(isHeic(head('heic'))).toBe(true);
  expect(isHeic(head('mif1'))).toBe(true);
  expect(isHeic(head('avif'))).toBe(false);
  expect(isHeic(head('qt  '))).toBe(false);
});

it('finds the notes inside HEIC', () => {
  const bytes = (text: string) => Uint8Array.from(text, (letter) => letter.charCodeAt(0)).buffer;
  const text = (data?: ArrayBuffer) => data && String.fromCharCode(...new Uint8Array(data));
  // The list of parts at the start names the notes too, long before they come.
  const list = 'ftypheic\0\0Exif\0\0\0\0\x0e';
  expect(text(notesIn(bytes(`${list}&\0\0\0\x06Exif\0\0MM\0*\0\0`)))).toBe('MM\0*\0\0');
  expect(text(notesIn(bytes(`${list}&\0\0\0\0II*\0\x08`)))).toBe('II*\0\x08');
  expect(notesIn(bytes(list))).toBeUndefined();
});

it('reads real files of a phone and a camera', async () => {
  const open = async (name: string) =>
    whenTaken(new Blob([await readFile(`apps/home/flows/media/${name}`)]));
  const uji = await open('Evening in Uji.HEIC');
  expect(uji.takenAt).toBe('2026-10-04T17:12:40+09:00');
  expect(uji.location?.lat).toBeCloseTo(34.88, 1);
  expect(await open('Morning walk.jpg')).toMatchObject({ takenAt: '2026-10-05T08:12:40+09:00' });
  expect(await open('Train ticket.pdf')).toEqual({});
});
