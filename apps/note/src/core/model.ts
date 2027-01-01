import type { CloudRecord } from '@tupa/schemas';
import { noteType, plain, readNote, type Note } from '@tupa/app-web/notes';
import { addDays, daysBetween } from '@tupa/app-web/time';
import { folded, partsOf } from './search';
import { type Trip } from './things';

export { firstWords, noteType, plain, readNote, type Note } from '@tupa/app-web/notes';

/** The last one changed comes first. */
export const readNotes = (records: readonly CloudRecord[]) =>
  records
    .filter(({ type }) => type === noteType)
    .map(readNote)
    .sort((a, b) => b.changed - a.changed || (a.id < b.id ? 1 : -1));

const foldedWords = new WeakMap<Note, string>();
/** Taking the signs out of thousands of notes is slow, so it is done once for each. */
function wordsOf(note: Note) {
  let words = foldedWords.get(note);
  if (words === undefined) {
    words = folded([note.title, plain(note.content), ...note.tags].join('\n'));
    foldedWords.set(note, words);
  }
  return words;
}

/** `nameOf` tells what a record in a note is called today. The note itself holds the name it had before. */
export const findNotes = (
  notes: readonly Note[],
  q: string,
  nameOf: (id: string) => string | undefined = () => undefined,
) => {
  const parts = partsOf(q);
  if (!parts.length) return [...notes];
  return notes.filter((note) => {
    const names = folded(note.refs.map(({ id }) => nameOf(id) ?? '').join('\n'));
    return parts.every((part) => wordsOf(note).includes(part) || names.includes(part));
  });
};

/** The trip itself or anything that lies in its zone, such as a plan. */
const isAbout = ({ id, zoneId }: Trip, note: Note) =>
  note.refs.some((ref) => ref.id === id || (ref.zoneId === zoneId && zoneId !== note.zoneId));

export interface Group {
  /** `first` for what is kept on top and the last month, then `year` or a year such as 2024. */
  key: string;
  notes: Note[];
}
/** By the time of the last change, with the notes that are kept on top before all others. */
export function groupNotes(notes: readonly Note[], today: string, dayOf: (time: number) => string) {
  const groups = new Map<string, Note[]>();
  const add = (key: string, note: Note) => {
    const group = groups.get(key);
    if (group) group.push(note);
    else groups.set(key, [note]);
  };
  for (const note of notes) if (note.star) add('first', note);
  const month = addDays(today, -30);
  for (const note of notes) {
    if (note.star) continue;
    const day = dayOf(note.changed);
    if (day >= month) add('first', note);
    else if (day.slice(0, 4) === today.slice(0, 4)) add('year', note);
    else add(day.slice(0, 4), note);
  }
  return [...groups].map(([key, notes]): Group => ({ key, notes }));
}

export interface Near {
  trip: Trip;
  /** Days until it begins. 0 or less while it is under way. */
  days: number;
  notes: Note[];
}
/** The trip that is under way or begins within six weeks, if a note is about it. */
export function nearTrip(
  notes: readonly Note[],
  trips: readonly Trip[],
  /** The day it is now where the trip is. */
  dayIn: (trip: Trip) => string,
) {
  return trips
    .filter((trip) => {
      const today = dayIn(trip);
      return trip.from && trip.to >= today && daysBetween(today, trip.from) <= 42;
    })
    .sort((a, b) => (a.from < b.from ? -1 : 1))
    .map((trip): Near => ({
      trip,
      days: daysBetween(dayIn(trip), trip.from),
      notes: notes.filter((note) => isAbout(trip, note)),
    }))
    .find((near) => near.notes.length > 0);
}

/** Other notes about the trips of this one. */
export const besides = (notes: readonly Note[], trips: readonly Trip[], note: Note) => {
  const about = trips.filter((trip) => isAbout(trip, note));
  return notes.filter((one) => one.id !== note.id && about.some((trip) => isAbout(trip, one)));
};

/** The notes in which this record is. */
export const mentions = (notes: readonly Note[], id: string) =>
  notes.filter((note) => note.id !== id && note.refs.some((ref) => ref.id === id));
