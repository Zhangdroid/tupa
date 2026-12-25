import type { Stop, TripView } from './model';
import { addDays } from './time';

/** The words for what a calendar has no field for. */
export interface CalendarWords {
  number: string;
  confirmation: string;
  seat: string;
  room: string;
}

const escaped = (text: string) => text.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
const utc = (instant: string | number) =>
  new Date(instant).toISOString().replace(/[-:]|\.\d+/g, '');
const plain = (day: string) => day.replaceAll('-', '');

/** A line of the format holds 75 bytes, and what is longer goes on after a space. */
function folded(line: string) {
  const bytes = new TextEncoder();
  const lines: string[] = [];
  let now = '';
  let size = 0;
  for (const letter of line) {
    const more = bytes.encode(letter).length;
    if (size + more > 75) {
      lines.push(now);
      now = ' ';
      size = 1;
    }
    now += letter;
    size += more;
  }
  return [...lines, now].join('\r\n');
}

/**
 * All plans of a trip as a file that every calendar reads. Each plan keeps its name, so a second
 * file changes the plans that are there instead of adding them again.
 */
export function toCalendar(trip: Pick<TripView, 'title' | 'days'>, words: CalendarWords) {
  const events = trip.days.flatMap(({ stops }) => stops).flatMap((stop) => event(stop, words));
  return (
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Tupa//Trip//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${escaped(trip.title)}`,
      ...events,
      'END:VCALENDAR',
    ]
      .map(folded)
      .join('\r\n') + '\r\n'
  );
}

function event({ record, day }: Stop, words: CalendarWords): string[] {
  const { title, start, end, anytime, itineraryV1: details } = record.payload;
  // The clock of a record begins with the time of its last change.
  const changed = Number.parseInt(record.updatedAt, 10) || 0;
  const where = [...new Set([details.place, details.address])].filter(Boolean).join(', ');
  const about = [
    details.notes,
    details.number && `${words.number}: ${details.number}`,
    details.confirmation && `${words.confirmation}: ${details.confirmation}`,
    details.seat && `${words.seat}: ${details.seat}`,
    details.room && `${words.room}: ${details.room}`,
  ].filter(Boolean);
  return [
    'BEGIN:VEVENT',
    `UID:${record.id}@tupa`,
    `DTSTAMP:${utc(changed)}`,
    `SEQUENCE:${Math.max(0, Math.floor(changed / 1000) - 1_700_000_000)}`,
    ...(anytime
      ? [`DTSTART;VALUE=DATE:${plain(day)}`, `DTEND;VALUE=DATE:${plain(addDays(day, 1))}`]
      : [`DTSTART:${utc(start)}`, ...(end ? [`DTEND:${utc(end)}`] : [])]),
    `SUMMARY:${escaped(title)}`,
    ...(where ? [`LOCATION:${escaped(where)}`] : []),
    ...(details.latitude !== undefined && details.longitude !== undefined
      ? [`GEO:${details.latitude};${details.longitude}`]
      : []),
    ...(about.length ? [`DESCRIPTION:${escaped(about.join('\n'))}`] : []),
    ...(details.link ? [`URL:${details.link.replace(/\s/g, '')}`] : []),
    ...(details.status === 'maybe' ? ['STATUS:TENTATIVE'] : []),
    // Someone in a hotel or with a free afternoon can still be asked for a meeting.
    ...(anytime || details.kind === 'stay' ? ['TRANSP:TRANSPARENT'] : []),
    'END:VEVENT',
  ];
}
