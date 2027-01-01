import { addDays } from '@tupa/app-web/time';
import { dayIn, lunarOf } from './calendar';
import type { Coming } from './model';

const escape = (text: string) =>
  text.replace(/[\\;,]/g, (sign) => `\\${sign}`).replace(/\n/g, '\\n');
/** A line may have 75 bytes, and no character is torn apart. */
function fold(line: string) {
  const lines = [''];
  let size = 0;
  for (const sign of line) {
    const bytes = new TextEncoder().encode(sign).length;
    if (size + bytes > 73) {
      lines.push('');
      size = 0;
    }
    lines[lines.length - 1] += sign;
    size += bytes;
  }
  return lines.join('\r\n ');
}
/** So many years of a lunar day are written out, because calendars can't count them. */
const ahead = 20;

/**
 * All days as a calendar with an alarm at 9 in the morning. It says no age, which would be wrong the
 * next year. Each day keeps its name, so a newer file replaces the older one.
 */
export function calendarOf(days: readonly Coming[], titleOf: (day: Coming) => string, now: Date) {
  const plain = (day: string) => day.replaceAll('-', '');
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, '');
  const events = days.flatMap((one) => {
    const { key, day, yearly } = one;
    const year = yearly.lunar ? lunarOf(day).year : 0;
    const all = yearly.lunar
      ? Array.from({ length: ahead }, (_, at) => dayIn(yearly, year + at)).filter(Boolean)
      : [day];
    return all.flatMap((start) => [
      'BEGIN:VEVENT',
      `UID:${key}${yearly.lunar ? `-${plain(start)}` : ''}@people.tupa`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${plain(start)}`,
      `DTEND;VALUE=DATE:${plain(addDays(start, 1))}`,
      ...(yearly.lunar
        ? []
        : // In years without it, the last day of February.
          yearly.month === 2 && yearly.day === 29
          ? ['RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1']
          : ['RRULE:FREQ=YEARLY']),
      `SUMMARY:${escape(titleOf(one))}`,
      'TRANSP:TRANSPARENT',
      ...['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escape(titleOf(one))}`],
      ...['TRIGGER:PT9H', 'END:VALARM', 'END:VEVENT'],
    ]);
  });
  return (
    ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Tupa//People//EN', ...events, 'END:VCALENDAR']
      .map(fold)
      .join('\r\n') + '\r\n'
  );
}
