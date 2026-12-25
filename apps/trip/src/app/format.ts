import { dateFormat } from '@tupa/schemas/formats';
import { useMemo } from 'react';
import { useLocale, useRegion, useTranslations } from '@tupa/app-web/i18n';
import type { Phase, StopRecord, TripSummary } from '../core/model';
import { formatMoney, fractionDigits } from '../core/money';
import { addDays, today } from '../core/time';

/** Dates, times and money the way this language writes them. */
export function useFormats() {
  const locale = useLocale();
  const region = useRegion();
  const t = useTranslations();
  return useMemo(() => {
    const dates = (options: Intl.DateTimeFormatOptions) =>
      dateFormat(locale, { timeZone: 'UTC', ...options });
    // The short month in Chinese is a bare number, which reads like a fraction.
    const month = locale.startsWith('zh') ? 'long' : 'short';
    const short = dates({ month, day: 'numeric' });
    const long = dates({ month: 'long', day: 'numeric', weekday: 'long' });
    const weekdayLong = dates({ weekday: 'long' });
    // Alone it is the other way round: 十二月 when long, 12月 when short.
    const monthOnly = dates({ month: locale.startsWith('zh') ? 'short' : 'long' });
    const weekday = dates({ weekday: 'short' });
    const at = (day: string) => new Date(day);
    const clocks = new Map<string, Intl.DateTimeFormat>();
    /** Whether the reader writes 2 PM or 14:00 depends on where they live. */
    const clock = (instant: string, timeZone: string) => {
      let format = clocks.get(timeZone);
      if (!format) {
        format = dateFormat(region, {
          timeZone,
          hour: 'numeric',
          minute: '2-digit',
        });
        clocks.set(timeZone, format);
      }
      return format.format(new Date(instant));
    };
    const thisYear = new Date().getUTCFullYear();

    return {
      day: (day: string) => short.format(at(day)),
      longDay: (day: string) => long.format(at(day)),
      weekdayLong: (day: string) => weekdayLong.format(at(day)),
      month: (day: string) => monthOnly.format(at(day)),
      weekday: (day: string) => weekday.format(at(day)),
      /** Leaves the year out while it is this one. */
      range(from: string, to: string) {
        const sameYear =
          at(from).getUTCFullYear() === thisYear && at(to).getUTCFullYear() === thisYear;
        const format = sameYear ? short : dates({ year: 'numeric', month, day: 'numeric' });
        if (from === to) return format.format(at(from));
        // Chinese and Japanese ranges come out as 12/21 - 12/27, so join two written dates instead.
        const sign = locale.startsWith('zh') ? '–' : locale.startsWith('ja') ? '～' : undefined;
        if (!sign) return format.formatRange(at(from), at(to));
        const ending =
          from.slice(0, 7) === to.slice(0, 7)
            ? dates({ day: 'numeric' })
            : from.slice(0, 4) === to.slice(0, 4)
              ? short
              : format;
        return `${format.format(at(from))}${sign}${ending.format(at(to))}`;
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
      clock,
      comma: /^(zh|ja)/.test(locale) ? '、' : ', ',
      /** A time of a day without a place, such as '14:00'. */
      time: (time: string) => clock(`2000-01-01T${time}:00Z`, 'UTC'),
      start: ({ payload }: StopRecord) => clock(payload.start, payload.itineraryV1.timeZone),
      end: ({ payload }: StopRecord) =>
        payload.end &&
        clock(payload.end, payload.itineraryV1.endTimeZone ?? payload.itineraryV1.timeZone),
      money: (minor: number | bigint, currency: string) => formatMoney(minor, currency, locale),
      /** For little room: a long amount loses its cents, and one of millions is rounded, such as ¥1.2M. */
      sum(minor: number, currency: string) {
        const exact = formatMoney(minor, currency, locale);
        if (exact.length <= 9) return exact;
        const unit = 10 ** fractionDigits(currency);
        const whole = formatMoney(Math.round(minor / unit) * unit, currency, locale);
        return whole.length <= 10 ? whole : formatMoney(minor, currency, locale, true);
      },
      /** Destination, dates and, where no faces show it, the company in one line. */
      facts(trip: TripSummary, company = true) {
        const { startDay, endDay } = trip.details;
        const names = trip.destinations.map(({ name }) => name);
        // The name of the trip often says them already.
        const told = names.every((name) => trip.title.includes(name));
        return [
          !told && names.join(this.comma),
          startDay && this.range(startDay, endDay ?? startDay),
          company && trip.people.length > 1 && t('trip.people', { count: trip.people.length }),
        ].filter((fact): fact is string => Boolean(fact));
      },
    };
  }, [locale, region, t]);
}
