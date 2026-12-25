/**
 * Days are 'YYYY-MM-DD' and times 'HH:MM', without a time zone. All arithmetic runs in UTC, so a
 * change to summer time never adds or drops a day.
 */
const DAY = 86_400_000;
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
const text = (time: number) => new Date(time).toISOString().slice(0, 10);

export const isDay = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = at(value);
  // Some engines read February 30 as March 2.
  return !Number.isNaN(time) && text(time) === value;
};
export const addDays = (day: string, count: number) => text(at(day) + count * DAY);
export const daysBetween = (from: string, to: string) => Math.round((at(to) - at(from)) / DAY);

/** The same day in another month, or its last day when that month is shorter. */
export const addMonths = (day: string, count: number) => {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const last = new Date(Date.UTC(year, month + count, 0)).getUTCDate();
  return text(Date.UTC(year, month - 1 + count, Math.min(date, last)));
};

export const today = () => {
  const now = new Date();
  return text(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
};

/** 0 is Sunday. */
export const weekStart = (locale: string): number => {
  // A person can choose it, such as `en-US-u-fw-mon`. Not every browser reads that.
  const chosen = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(
    /-u-(?:.*-)?fw-(\w{3})/.exec(locale)?.[1] ?? '',
  );
  if (chosen >= 0) return chosen;
  const info = new Intl.Locale(locale) as Intl.Locale & {
    getWeekInfo?: () => { firstDay: number };
    weekInfo?: { firstDay: number };
  };
  const first = (info.getWeekInfo?.() ?? info.weekInfo)?.firstDay;
  if (first !== undefined) return first % 7;
  // Firefox does not know the start of the week.
  return /^en(-(US|CA|AU))?(-u-|$)|^(ja|ko|he|pt-BR|zh-(Hant|TW|HK))/.test(locale) ? 0 : 1;
};

/** Six weeks, so that the calendar keeps its height from month to month. */
export const weeksOf = (month: string, firstDay: number): string[][] => {
  const first = `${month}-01`;
  const lead = (new Date(at(first)).getUTCDay() - firstDay + 7) % 7;
  return Array.from({ length: 6 }, (_, week) =>
    Array.from({ length: 7 }, (_day, day) => addDays(first, week * 7 + day - lead)),
  );
};

export const formatDay = (day: string, locale: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(at(day));

/**
 * Short enough for half a row. The weekday helps with a day in the coming months, and the year with
 * one that is further away.
 */
export const shortDay = (day: string, locale: string) => {
  const distance = daysBetween(today(), day);
  if (distance > -180 && distance < 330)
    return formatDay(day, locale, { month: 'short', day: 'numeric', weekday: 'short' });
  const isWide = /^(zh|ja|ko)/.test(locale);
  return formatDay(day, locale, {
    year: 'numeric',
    month: isWide ? 'numeric' : 'short',
    day: 'numeric',
  });
};

const pad = (value: number) => String(value).padStart(2, '0');
export const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
/** Runs on past midnight. */
export const timeOf = (minutes: number) => {
  const inDay = ((minutes % 1440) + 1440) % 1440;
  return `${pad(Math.floor(inDay / 60))}:${pad(inDay % 60)}`;
};

export const usesHalfDays = (locale: string) =>
  new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions().hour12 ?? false;
export const formatTime = (time: string, locale: string) =>
  new Intl.DateTimeFormat(locale, {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(minutesOf(time) * 60_000);
/** The words for morning and afternoon. */
export const halfDays = (locale: string) =>
  [0, 12].map(
    (hour) =>
      new Intl.DateTimeFormat(locale, { hour: 'numeric', hour12: true, timeZone: 'UTC' })
        .formatToParts(hour * 3_600_000)
        .find((part) => part.type === 'dayPeriod')?.value ?? '',
  ) as [string, string];

/** Under an hour in minutes, and from there in hours: 45 min, 1.5 hr. */
export const formatDuration = (minutes: number, locale: string) => {
  const hours = minutes >= 60;
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: hours ? 'hour' : 'minute',
    unitDisplay: 'short',
    maximumFractionDigits: 1,
  }).format(hours ? minutes / 60 : minutes);
};

/** Reads what people type: 9, 930, 9:30, 21.15, 9pm, 下午3:20. Returns null for anything else. */
/** 七, 十二 or 二十 */
function numberOf(said: string): number | undefined {
  const digit = (one: string) =>
    '〇一二三四五六七八九'.indexOf(one.replace(/[两兩]/, '二').replace('零', '〇'));
  const [tens, ones, more] = said.split('十');
  if (more !== undefined || tens === undefined || tens.length > 1) return undefined;
  if (ones === undefined) return digit(tens);
  if (ones.length > 1) return undefined;
  return (tens ? digit(tens) : 1) * 10 + (ones ? digit(ones) : 0);
}

/**
 * Where a day has two halves, `half` tells which one 7:30 means. Over 6:30 PM it is the evening, and
 * an end is the first 7:30 after the start.
 */
export const parseTime = (
  input: string,
  half?: { near?: string | undefined; after?: string | undefined },
): string | null => {
  const value = input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s/g, '')
    .replace(/[〇零一二两兩三四五六七八九十]+/g, (said) => String(numberOf(said) ?? said))
    // 七点一刻 and 7点半
    .replace(/[点點时時:]半$/, '点30')
    .replace(/([点點时時])([13])刻$/, (_, mark: string, many: string) => mark + Number(many) * 15);
  const match =
    /^(上午|下午|早上|早晨|凌晨|清晨|中午|傍晚|晚上|夜里|夜裡|午前|午後|am|pm)?(\d{1,2})(?:[:.h点點时時]?(\d{2})分?|[:.h点點时時]钟?|点钟|點鐘)?(a\.?m?\.?|p\.?m?\.?)?$/.exec(
      value,
    );
  if (!match) return null;
  const [, front, hourText, minuteText, back] = match;
  let hour = Number(hourText);
  const minute = Number(minuteText ?? 0);
  const said = front ?? back;
  // 07:30 is the morning.
  if (!said && half && hour > 0 && hour < 12 && !hourText!.startsWith('0')) {
    const { near = '', after } = half;
    const wait = after ? (hour * 60 + minute - minutesOf(after) + 1440) % 1440 || 1440 : 0;
    if (after ? wait > 720 : near >= '12') hour += 12;
  }
  if (said) {
    if (hour < 1 || hour > 12) {
      if (hour > 23) return null;
    } else {
      const isAfternoon =
        /^(p|下午|傍晚|午後)/.test(said) ||
        // 晚上12点 is midnight, and 中午11点 is before noon.
        (/^(晚上|夜里|夜裡)$/.test(said) && hour > 4 && hour < 12) ||
        (said === '中午' && (hour < 11 || hour === 12));
      hour = (hour % 12) + (isAfternoon ? 12 : 0);
    }
  }
  return hour < 24 && minute < 60 ? `${pad(hour)}:${pad(minute)}` : null;
};
