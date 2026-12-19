// Dates, times and money for the /i page, in the reader's language. Trip
// dates and times are local wall-clock values, so they are formatted in UTC
// and never shifted by the reader's own time zone.

const date = (day: string) => new Date(`${day.slice(0, 10)}T00:00:00Z`);

const DAY: Intl.DateTimeFormatOptions = {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
};

/** "Sat, Feb 14". */
export function formatDay(locale: string, day: string): string {
  return new Intl.DateTimeFormat(locale, DAY).format(date(day));
}

/** "Sat, Feb 14, 9:30 AM", or only the day when there is no time. */
export function formatWhen(locale: string, when: string): string {
  if (when.length <= 10) return formatDay(locale, when);
  const [hh = '0', mm = '0'] = when.slice(11, 16).split(':');
  const moment = new Date(
    Date.UTC(
      Number(when.slice(0, 4)),
      Number(when.slice(5, 7)) - 1,
      Number(when.slice(8, 10)),
      Number(hh),
      Number(mm),
    ),
  );
  return new Intl.DateTimeFormat(locale, { ...DAY, hour: 'numeric', minute: '2-digit' }).format(
    moment,
  );
}

/** "Feb 12 – 16, 2026", with the year once. */
export function formatRange(locale: string, start: string, end: string): string {
  const format = new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return start === end ? format.format(date(start)) : format.formatRange(date(start), date(end));
}

/** "$86.40" or "¥3,200", with the currency's own number of decimals. */
export function formatMoney(locale: string, amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(amount);
  } catch {
    // A code Intl does not know: show it as written.
    return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(amount)} ${currency}`;
  }
}

export type Platform = 'ios' | 'android' | 'other';

/**
 * The reader's platform, for install guidance only. iPadOS reports itself as
 * a Mac, so a Mac with a touch screen counts as iOS.
 */
export function platformOf(userAgent: string, maxTouchPoints = 0): Platform {
  if (/iPhone|iPad|iPod/.test(userAgent)) return 'ios';
  if (/Macintosh/.test(userAgent) && maxTouchPoints > 1) return 'ios';
  if (/Android/.test(userAgent)) return 'android';
  return 'other';
}

/**
 * The same link under the app's own scheme, `tupa://i#…`, which opens the
 * app from pages where a universal link would stay in the browser.
 */
export function schemeLink(scheme: string, linkPath: string, fragment: string): string {
  const path = linkPath.replace(/^\/+/, '');
  const hash = fragment.startsWith('#') ? fragment : `#${fragment}`;
  return `${scheme}://${path}${hash}`;
}
