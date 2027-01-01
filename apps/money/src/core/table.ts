import { fromMinor, type Line } from './model';

/** A program for tables counts a text that begins like this as a formula. */
const formula = /^[=+\-@\t\r]/;
const cell = (value: string | number) => {
  const text = typeof value === 'string' && formula.test(value) ? `'${value}` : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/** The expenses as a table that every program for tables opens, the oldest first. */
export function tableOf(
  lines: readonly Line[],
  heads: Record<'day' | 'name' | 'kind' | 'amount' | 'currency' | 'trip', string>,
  nameOf: (kind: Line['kind']) => string,
) {
  const rows = lines
    .toReversed()
    .map(({ day, title, kind, minor, currency, trip }) => [
      ...[day, title || nameOf(kind), nameOf(kind)],
      ...[fromMinor(minor, currency), currency, trip?.tripTitle ?? ''],
    ]);
  const { day, name, kind, amount, currency, trip } = heads;
  // Excel takes the letters for another alphabet without the sign at the start.
  return `\uFEFF${[[day, name, kind, amount, currency, trip], ...rows]
    .map((row) => row.map(cell).join(','))
    .join('\r\n')}\r\n`;
}
