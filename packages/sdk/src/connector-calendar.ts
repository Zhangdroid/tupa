import { day, formatter, resolve } from '@tupa/schemas/wall-time';
type CalendarDate = { wall: number; dateOnly: boolean; zone?: string };

function invalidDate(): never {
  throw Error('invalid_calendar_date');
}

function parseDate(line: string, stamp = false): CalendarDate {
  const colon = line.indexOf(':');
  const [, ...parameters] = line.slice(0, colon).split(';');
  const value = line.slice(colon + 1);
  let zone: string | undefined;
  let type: string | undefined;
  for (const parameter of parameters) {
    const tz = /^TZID=(?:"([^"]+)"|([^"]+))$/i.exec(parameter);
    const kind = /^VALUE=(DATE|DATE-TIME)$/i.exec(parameter);
    if (tz && !zone) zone = tz[1] ?? tz[2];
    else if (kind && !type) type = kind[1]!.toUpperCase();
    else invalidDate();
  }
  const dateOnly = /^\d{8}$/.test(value);
  if (
    (type && (type === 'DATE') !== dateOnly) ||
    (dateOnly && (stamp || zone)) ||
    (stamp && zone) ||
    (!dateOnly &&
      (!/^\d{8}T(?:[01]\d|2[0-3])[0-5]\d[0-5]\dZ?$/.test(value) ||
        value.endsWith('Z') === Boolean(zone)))
  )
    invalidDate();
  const date = value.slice(0, 4) + '-' + value.slice(4, 6) + '-' + value.slice(6, 8);
  const time = dateOnly
    ? '00:00:00'
    : [value.slice(9, 11), value.slice(11, 13), value.slice(13, 15)].join(':');
  const wall = Date.parse(date + 'T' + time + 'Z');
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0, 10) !== date) invalidDate();
  return { wall, dateOnly, ...(zone ? { zone } : {}) };
}

function recurrence(start: number, line?: string) {
  if (!line) return { count: 1, offset: (_index: number) => 0, byDate: false };
  const fields = new Map<string, string>();
  if (!/^RRULE:/i.test(line)) throw Error('unsupported_calendar_recurrence');
  for (const part of line.slice(6).toUpperCase().split(';')) {
    const match = /^(FREQ|COUNT|INTERVAL|BYDAY)=([A-Z0-9,]+)$/.exec(part);
    if (!match || fields.has(match[1]!)) throw Error('unsupported_calendar_recurrence');
    fields.set(match[1]!, match[2]!);
  }
  const freq = fields.get('FREQ');
  const count = fields.get('COUNT') ?? '';
  const interval = fields.get('INTERVAL') ?? '1';
  if (
    (freq !== 'DAILY' && freq !== 'WEEKLY') ||
    !/^[1-9]\d{0,2}$/.test(count) ||
    Number(count) > 128 ||
    !/^[1-9]\d{0,2}$/.test(interval) ||
    Number(interval) > 365
  )
    throw Error('unsupported_calendar_recurrence');
  const step = day * Number(interval) * (freq === 'DAILY' ? 1 : 7);
  const byDay = fields.get('BYDAY');
  if (!byDay)
    return { count: Number(count), offset: (index: number) => step * index, byDate: false };
  if (freq !== 'WEEKLY' || byDay.length > 20) throw Error('unsupported_calendar_recurrence');
  const names = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
  const days = byDay
    .split(',')
    .map((name) => names.indexOf(name))
    .sort((a, b) => a - b);
  const initial = (new Date(start).getUTCDay() + 6) % 7;
  const first = days.indexOf(initial);
  if (first < 0 || days.includes(-1) || new Set(days).size !== days.length)
    throw Error('unsupported_calendar_recurrence');
  return {
    count: Number(count),
    byDate: days.length > 1,
    offset(index: number) {
      // Monday starts the week. Discard weekdays before DTSTART only in week one.
      const position = first + index;
      return (
        Math.floor(position / days.length) * step + (days[position % days.length]! - initial) * day
      );
    },
  };
}

function iso(instant: number) {
  const date = new Date(instant);
  if (date.getUTCFullYear() > 9999 || date.getUTCFullYear() < 1) invalidDate();
  return date.toISOString();
}

export function calendarSchedule(event: ReadonlyMap<string, string>) {
  const start = parseDate(event.get('DTSTART') ?? invalidDate());
  const { count, offset, byDate } = recurrence(start.wall, event.get('RRULE'));
  const end = event.has('DTEND') ? parseDate(event.get('DTEND')!) : undefined;
  if (event.has('DTSTAMP')) parseDate(event.get('DTSTAMP')!, true);
  if (end && end.dateOnly !== start.dateOnly) invalidDate();
  const zone = start.zone ? formatter(start.zone) : undefined;
  const first = resolve(start.wall, zone);
  // DTEND sets an exact elapsed duration, even when a later occurrence spans DST.
  const duration = end
    ? resolve(end.wall, end.zone ? formatter(end.zone) : undefined) - first
    : undefined;
  if (duration !== undefined && duration <= 0) throw Error('invalid_calendar_interval');
  return Array.from({ length: count }, (_, index) => {
    const wall = start.wall + offset(index);
    const instant = index ? resolve(wall, zone) : first;
    return {
      start: iso(instant),
      ...(byDate ? { occurrenceDay: iso(wall).slice(0, 10) } : {}),
      ...(duration !== undefined ? { end: iso(instant + duration) } : {}),
      ...(start.zone ? { timeZone: start.zone } : {}),
    };
  });
}

/** Normalize an explicit recurrence exception with the same value type as DTSTART. */
export function calendarException(line: string, startLine: string) {
  const colon = line.indexOf(':');
  const values = line.slice(colon + 1).split(',');
  if (values.length > 128) throw Error('calendar_expansion_too_large');
  const start = parseDate(startLine);
  return values.map((value) => {
    const date = parseDate(line.slice(0, colon + 1) + value);
    if (date.dateOnly !== start.dateOnly) invalidDate();
    return iso(resolve(date.wall, date.zone ? formatter(date.zone) : undefined));
  });
}
