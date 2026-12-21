const hour = 3_600_000;
export const day = 24 * hour;

export function formatter(timeZone: string) {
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
export function resolve(wall: number, format?: Intl.DateTimeFormat) {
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
