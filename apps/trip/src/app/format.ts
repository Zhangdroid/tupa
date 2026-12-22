import { useMemo } from 'react';
import { useLocale, useTranslations } from '@tupa/app-web/i18n';
import type { Phase, StopRecord, TripSummary } from '../core/model';
import { formatMoney } from '../core/money';
import { addDays, localClock, today } from '../core/time';

/** Dates, times and money the way this language writes them. */
export function useFormats() {
  const locale = useLocale();
  const t = useTranslations();
  return useMemo(() => {
    const dates = (options: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...options });
    // The short month in Chinese is a bare number, which reads like a fraction.
    const month = locale.startsWith('zh') ? 'long' : 'short';
    const short = dates({ month, day: 'numeric' });
    const long = dates({ month: 'long', day: 'numeric', weekday: 'long' });
    const weekday = dates({ weekday: 'short' });
    const at = (day: string) => new Date(day);
    const thisYear = new Date().getUTCFullYear();

    return {
      day: (day: string) => short.format(at(day)),
      longDay: (day: string) => long.format(at(day)),
      weekday: (day: string) => weekday.format(at(day)),
      /** Leaves the year out while it is this one. */
      range(from: string, to: string) {
        const sameYear =
          at(from).getUTCFullYear() === thisYear && at(to).getUTCFullYear() === thisYear;
        const format = sameYear ? short : dates({ year: 'numeric', month, day: 'numeric' });
        if (from === to) return format.format(at(from));
        // Chinese ranges come out as 12/21 - 12/27, so join two written dates instead.
        const ending = from.slice(0, 7) === to.slice(0, 7) ? dates({ day: 'numeric' }) : short;
        return locale.startsWith('zh')
          ? `${format.format(at(from))}–${ending.format(at(to))}`
          : format.formatRange(at(from), at(to));
      },
      relativeDay(day: string, timeZone: string) {
        const now = today(timeZone);
        if (day === now) return t('common.today');
        if (day === addDays(now, 1)) return t('common.tomorrow');
        if (day === addDays(now, -1)) return t('common.yesterday');
        return undefined;
      },
      phase(phase: Phase) {
        if (phase.kind === 'upcoming') return t('phase.upcoming', { days: phase.days });
        if (phase.kind === 'now') return t('phase.now', { day: phase.day, of: phase.of });
        return t(`phase.${phase.kind}`);
      },
      duration(minutes: number) {
        const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
        if (!hours) return t('trip.minutes', { minutes: rest });
        if (!rest) return t('trip.hours', { hours });
        return t('trip.hoursMinutes', { hours, minutes: rest });
      },
      start: ({ payload }: StopRecord) => localClock(payload.start, payload.itineraryV1.timeZone),
      end: ({ payload }: StopRecord) =>
        payload.end &&
        localClock(payload.end, payload.itineraryV1.endTimeZone ?? payload.itineraryV1.timeZone),
      money: (minor: number | bigint, currency: string) => formatMoney(minor, currency, locale),
      /** Destination, dates and company in one line. */
      facts(trip: TripSummary) {
        const { destination, startDay, endDay } = trip.details;
        return [
          destination !== trip.title && destination,
          startDay && this.range(startDay, endDay ?? startDay),
          trip.people.length > 1 && t('trip.people', { count: trip.people.length }),
        ].filter((fact): fact is string => Boolean(fact));
      },
    };
  }, [locale, t]);
}
