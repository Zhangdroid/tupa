import { parseImport } from '@tupa/schemas/import';
import type { Connector, ConnectorItem } from './connector';

const properties = new Set([
  'UID',
  'SEQUENCE',
  'DTSTAMP',
  'DTSTART',
  'DTEND',
  'SUMMARY',
  'DESCRIPTION',
  'STATUS',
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
  const event = new Map<string, string>();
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
      stack.push(component);
    } else if (name === 'END') {
      const component = value.toUpperCase();
      if (stack.pop() !== component) throw Error('invalid_calendar');
      if (component === 'VEVENT') {
        result.push(item(event));
        event.clear();
      }
    } else if (stack.length === 1 && stack[0] === 'VEVENT') {
      if (['RRULE', 'RDATE', 'EXDATE', 'EXRULE', 'RECURRENCE-ID', 'DURATION'].includes(name))
        throw Error('unsupported_calendar_event');
      if (!properties.has(name)) continue;
      if (event.has(name)) throw Error('duplicate_calendar_property');
      if (/^(DTSTART|DTEND|DTSTAMP)$/.test(name)) {
        const date = value.slice(0, 8);
        const iso = date.slice(0, 4) + '-' + date.slice(4, 6) + '-' + date.slice(6);
        if (
          !/^\d{8}(T(?:[01]\d|2[0-3])[0-5]\d[0-5]\dZ)?$/.test(value) ||
          (name === 'DTSTAMP' && value.length === 8) ||
          new Date(iso).toISOString().slice(0, 10) !== iso
        )
          throw Error('invalid_calendar_date');
      }
      event.set(name, line);
    }
  }
  if (stack.length) throw Error('invalid_calendar');
  return result;
}

function item(event: Map<string, string>): ConnectorItem {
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
  const { eventUid, start, end, modifiedAt } = row.payload;
  if (typeof end === 'string' && typeof start === 'string' && end <= start)
    throw Error('invalid_calendar_interval');
  const uid = typeof eventUid === 'string' ? eventUid : row.source;
  const revision =
    sequence !== undefined || modifiedAt
      ? (sequence ?? '0').padStart(10, '0') +
        '/' +
        (typeof modifiedAt === 'string' ? modifiedAt : '')
      : '';
  return { key: uid, revision, payload: { ...row.payload, eventUid: uid } };
}

/** Read one complete, user-selected UTF-8 calendar snapshot per run. */
export function icsConnector(readText: () => Promise<string>): Connector {
  return {
    kind: 'ics.v1',
    type: 'tupa.event',
    fields: ['title', 'start', 'end', 'description', 'eventUid', 'modifiedAt', 'status'],
    read: async () => calendar(await readText()),
  };
}
