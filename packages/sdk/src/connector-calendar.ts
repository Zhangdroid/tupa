const hour = 3_600_000;
const day = 24 * hour;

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

function formatter(timeZone: string) {
  if (timeZone.length > 100 || !/^(?:UTC|GMT|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(timeZone))
    throw Error('invalid_calendar_timezone');
  try {
    return new Intl.DateTimeFormat('en-US-u-ca-iso8601-nu-latn', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    throw Error('invalid_calendar_timezone');
  }
}

function localWall(format: Intl.DateTimeFormat, instant: number) {
  const parts = Object.fromEntries(
    format.formatToParts(instant).map(({ type, value }) => [type, value]),
  );
  const year = parts.year!.padStart(4, '0');
  return Date.parse(
    `${year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`,
  );
}

// Probe both sides of a possible transition. Only accept an instant that renders
// back to the exact requested wall time. Offsets may have fractional hours.
function resolve(wall: number, format?: Intl.DateTimeFormat) {
  if (!format) return wall;
  const offsets = new Set<number>();
  for (let t = wall - day; t <= wall + day; t += 6 * hour) offsets.add(localWall(format, t) - t);
  const matches = [...offsets]
    .map((offset) => wall - offset)
    .filter((t) => Number.isFinite(t) && localWall(format, t) === wall);
  if (!matches.length) throw Error('nonexistent_calendar_time');
  if (matches.length > 1) throw Error('ambiguous_calendar_time');
  return matches[0]!;
}

function recurrence(line?: string) {
  if (!line) return { count: 1, step: 0 };
  const fields = new Map<string, string>();
  if (!/^RRULE:/i.test(line)) throw Error('unsupported_calendar_recurrence');
  for (const part of line.slice(6).toUpperCase().split(';')) {
    const match = /^(FREQ|COUNT|INTERVAL)=([A-Z0-9]+)$/.exec(part);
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
  return { count: Number(count), step: day * Number(interval) * (freq === 'DAILY' ? 1 : 7) };
}

function iso(instant: number) {
  const date = new Date(instant);
  if (date.getUTCFullYear() > 9999 || date.getUTCFullYear() < 1) invalidDate();
  return date.toISOString();
}

export function calendarSchedule(event: ReadonlyMap<string, string>) {
  const { count, step } = recurrence(event.get('RRULE'));
  const start = parseDate(event.get('DTSTART') ?? invalidDate());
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
    const instant = index ? resolve(start.wall + index * step, zone) : first;
    return {
      start: iso(instant),
      ...(duration !== undefined ? { end: iso(instant + duration) } : {}),
      ...(start.zone ? { timeZone: start.zone } : {}),
    };
  });
}
