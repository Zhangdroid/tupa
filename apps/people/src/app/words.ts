import { useDays, useLocale, useRegion, useTranslations } from '@tupa/app-web/i18n';
import { daysBetween, deviceZone } from '@tupa/app-web/time';
import { dateFormat } from '@tupa/schemas/formats';
import { useMemo } from 'react';
import { lunarNames, type Yearly } from '../core/calendar';

/** Days, times and lists of names, written the way this language writes them. */
export function useWords(today: string) {
  const t = useTranslations('words');
  const locale = useLocale();
  const region = useRegion();
  const days = useDays();
  return useMemo(() => {
    const format = (options: Intl.DateTimeFormatOptions) => {
      const written = dateFormat(locale, { timeZone: 'UTC', ...options });
      return (day: string) => written.format(new Date(day));
    };
    const long = format({ dateStyle: 'long' });
    const dayOfYear = format({ month: 'long', day: 'numeric' });
    const weekday = format({ weekday: 'long' });
    const weekdayShort = format({ weekday: 'short' });
    /** From Monday, 0, to Sunday, 6. */
    const weekdayOf = (day: string) => (new Date(day).getUTCDay() + 6) % 7;
    const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    const isLeap = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    /** The day, with its year where that is another one. */
    const date = (day: string) =>
      day.slice(0, 4) === today.slice(0, 4) || daysBetween(today, day) < 300
        ? dayOfYear(day)
        : long(day);
    const list = new Intl.ListFormat(locale, { type: 'conjunction' });
    return {
      date,
      long,
      short: days.short,
      /** In five days, or tomorrow. */
      left: (count: number) =>
        // The number stays with its word at the end of a line.
        relative.format(count, 'day').replace(/(\d) /, '$1\u00a0'),
      /** As a part of a sentence: today, on Tuesday, or on March 3. */
      when(day: string) {
        const left = daysBetween(today, day);
        if (left < 2) return t(left ? 'tomorrow' : 'today');
        if (left < 7 && locale.startsWith('zh')) {
          // From Thursday on, Tuesday is the one of next week. No line ends within the word.
          const isNext = weekdayOf(day) < weekdayOf(today);
          const name = `${isNext ? '下' : ''}${weekdayShort(day)}`;
          return t('weekday', { day: Array.from(name).join('\u2060') });
        }
        return left < 7 ? t('weekday', { day: weekday(day) }) : t('date', { day: date(day) });
      },
      /** Ends the sentence with the days that are left. Today and tomorrow say it themselves. */
      rest(day: string) {
        const left = daysBetween(today, day);
        return left < 2 ? '' : t('rest', { days: left });
      },
      /** The same in a line of facts: September 1 · in 251 days. */
      dateAndLeft(day: string) {
        const left = this.left(daysBetween(today, day));
        return daysBetween(today, day) < 2 ? left : `${date(day)} · ${left}`;
      },
      weekday: weekdayShort,
      list: (names: readonly string[]) => list.format(names),
      /** A day that comes back every year, in the calendar that it is kept in. */
      yearly({ month, day, year, lunar }: Yearly) {
        const two = (value: number) => String(value).padStart(2, '0');
        if (lunar) {
          // Chinese has names for these months and days.
          const [monthName, dayName] = locale.startsWith('zh')
            ? lunarNames(month, day, locale === 'zh-Hant')
            : [month, day];
          return t('lunar', { month: monthName, day: dayName });
        }
        // A leap year knows every day.
        const at = `${year && isLeap(year) ? year : 2024}-${two(month)}-${two(day)}`;
        return year ? long(`${year}-${two(month)}-${two(day)}`) : dayOfYear(at);
      },
      /** What the clock shows there, unless it is the same as here. */
      clockIn(timeZone: string, now: Date) {
        try {
          const show = (timeZone: string) =>
            dateFormat(region, { timeZone, hour: 'numeric', minute: '2-digit' }).format(now);
          if (show(timeZone) === show(deviceZone())) return undefined;
          return show(timeZone);
        } catch {
          // A record can name a time zone that this browser does not know.
          return undefined;
        }
      },
    };
  }, [t, locale, region, days, today]);
}
