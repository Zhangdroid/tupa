import { parseImport } from '@tupa/schemas/import';
import type { Connector, ConnectorItem } from './connector';
import { calendarException, calendarSchedule } from './connector-calendar';

const properties = new Set([
  'UID',
  'SEQUENCE',
  'DTSTAMP',
  'DTSTART',
  'DTEND',
  'SUMMARY',
  'DESCRIPTION',
  'STATUS',
  'RRULE',
  'RECURRENCE-ID',
]);

// Feed only direct VEVENT properties into the shared calendar importer. A nested
// VALARM can have its own description, which must never replace the event text.
function calendar(text: string): ConnectorItem[] {
  const result: ConnectorItem[] = [];
  const lines = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n[ \t]/g, '')
    .trim()
    .split('\n');
  if (
    lines.shift()?.toUpperCase() !== 'BEGIN:VCALENDAR' ||
    lines.pop()?.toUpperCase() !== 'END:VCALENDAR'
  )
    throw Error('invalid_calendar');
  const stack: string[] = [];
  let extraOccurrences = 0;
  let expandedCharacters = 0;
  let embeddedZone = false;
  let usesZone = false;
  const event = new Map<string, string>();
  const excluded: string[] = [];
  const overrides: { item: ConnectorItem; occurrence: string; start: string }[] = [];
  const series = new Map<string, { start: string; positions: Map<string, number> }>();
  const omitted = new Set<number>();
  for (const line of lines) {
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon < 1) throw Error('invalid_calendar');
    const name = line.slice(0, colon).split(';')[0]!.toUpperCase();
    const value = line.slice(colon + 1);
    if (name === 'BEGIN') {
      const component = value.toUpperCase();
      if (component === 'VCALENDAR' || (component === 'VEVENT' && stack.length))
        throw Error('invalid_calendar');
      if (component === 'VTIMEZONE') embeddedZone = true;
      stack.push(component);
    } else if (name === 'END') {
      const component = value.toUpperCase();
      if (stack.pop() !== component) throw Error('invalid_calendar');
      if (component === 'VEVENT') {
        const schedule = calendarSchedule(event);
        if (schedule[0]!.timeZone || /;TZID=/i.test(event.get('DTEND')?.split(':')[0] ?? ''))
          usesZone = true;
        extraOccurrences += schedule.length - 1;
        expandedCharacters +=
          (schedule.length - 1) * [...event.values()].reduce((n, line) => n + line.length, 0);
        if (extraOccurrences > 4096 || expandedCharacters > 16 * 1024 * 1024)
          throw Error('calendar_expansion_too_large');
        const recurring = event.has('RRULE');
        const occurrence = event.get('RECURRENCE-ID');
        const start = event.get('DTSTART')!;
        const expanded = items(event, schedule);
        const uid = expanded[0]!.key;
        if ((excluded.length && !recurring) || (occurrence && recurring))
          throw Error('unsupported_calendar_event');
        if (occurrence) {
          if (overrides.length >= 4096) throw Error('calendar_expansion_too_large');
          overrides.push({ item: expanded[0]!, occurrence, start });
        } else {
          if (recurring) {
            if (series.has(uid)) throw Error('duplicate_calendar_series');
            const positions = new Map(
              schedule.map((dates, index) => [dates.start, result.length + index]),
            );
            series.set(uid, { start, positions });
            for (const exclusion of excluded)
              for (const date of calendarException(exclusion, start)) {
                const position = positions.get(date);
                if (position === undefined || omitted.has(position))
                  throw Error('invalid_calendar_exception');
                omitted.add(position);
              }
          }
          result.push(...expanded);
        }
        excluded.length = 0;
        event.clear();
      }
    } else if (stack.length === 1 && stack[0] === 'VEVENT') {
      if (name === 'EXDATE' || name === 'RECURRENCE-ID') {
        if (/;TZID=/i.test(line.slice(0, colon))) usesZone = true;
        if (name === 'EXDATE') {
          if (excluded.length >= 128) throw Error('calendar_expansion_too_large');
          excluded.push(line);
          continue;
        }
      }
      if (['RDATE', 'EXRULE', 'DURATION'].includes(name)) throw Error('unsupported_calendar_event');
      if (!properties.has(name)) continue;
      if (event.has(name)) throw Error('duplicate_calendar_property');
      event.set(name, line);
    }
  }
  if (stack.length) throw Error('invalid_calendar');
  if (embeddedZone && usesZone) throw Error('unsupported_calendar_vtimezone');
  const replaced = new Set<number>();
  for (const { item, occurrence, start } of overrides) {
    const master = series.get(item.key);
    if (!master || calendarException(occurrence, start).length !== 1)
      throw Error('invalid_calendar_exception');
    const position = master.positions.get(calendarException(occurrence, master.start)[0]!);
    if (position === undefined || omitted.has(position) || replaced.has(position))
      throw Error('invalid_calendar_exception');
    const key = result[position]!.key;
    result[position] = { ...item, key, payload: { ...item.payload, eventUid: key } };
    replaced.add(position);
  }
  return result.filter((_, index) => !omitted.has(index));
}

const occurrencePrefix = 'tupa-occurrence:v1:';

function items(
  event: Map<string, string>,
  schedule: ReturnType<typeof calendarSchedule>,
): ConnectorItem[] {
  const first = schedule[0]!;
  event.delete('RRULE');
  event.set('DTSTART', 'DTSTART:' + first.start.replace(/[-:]|\.000/g, ''));
  if (first.end) event.set('DTEND', 'DTEND:' + first.end.replace(/[-:]|\.000/g, ''));
  const sequence = event.get('SEQUENCE')?.split(':')[1];
  if (sequence !== undefined && (!/^\d{1,10}$/.test(sequence) || Number(sequence) > 2147483647))
    throw Error('invalid_sequence');
  const [row] = parseImport(
    'ics',
    ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', ...event.values(), 'END:VEVENT', 'END:VCALENDAR'].join(
      '\n',
    ),
  );
  if (!row?.source) throw Error('missing_calendar_uid');
  const { eventUid, modifiedAt } = row.payload;
  const uid = typeof eventUid === 'string' ? eventUid : row.source;
  const revision =
    sequence !== undefined || modifiedAt
      ? (sequence ?? '0').padStart(10, '0') +
        '/' +
        (typeof modifiedAt === 'string' ? modifiedAt : '')
      : '';
  if (uid.startsWith(occurrencePrefix)) throw Error('reserved_calendar_uid');
  return schedule.map(({ occurrenceDay, ...dates }, index) => {
    const key = index ? occurrencePrefix + (occurrenceDay ?? index + 1) + ':' + uid : uid;
    return { key, revision, payload: { ...row.payload, ...dates, eventUid: key } };
  });
}

/** Read one complete, user-selected UTF-8 calendar snapshot per run. */
export function icsConnector(readText: () => Promise<string>): Connector {
  return {
    kind: 'ics.v1',
    type: 'tupa.event',
    fields: [
      'title',
      'start',
      'end',
      'description',
      'eventUid',
      'modifiedAt',
      'status',
      'timeZone',
    ],
    read: async () => calendar(await readText()),
  };
}
