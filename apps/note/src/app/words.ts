import { useDays, useLocale, useRegion, useTranslations } from '@tupa/app-web/i18n';
import { addDays, deviceZone, daysBetween, today } from '@tupa/app-web/time';
import { dateFormat } from '@tupa/schemas/formats';
import { useMemo } from 'react';
import type { Fact, Thing, Trip } from '../core/things';

/** Days, times, sums and names, written the way this language writes them. */
export function useWords() {
  const t = useTranslations();
  const locale = useLocale();
  const region = useRegion();
  const days = useDays();
  return useMemo(() => {
    const now = today();
    const at = (day: string) => new Date(day);
    const month = locale.startsWith('zh') ? 'long' : 'short';
    const write = (day: string, options: Intl.DateTimeFormatOptions) =>
      dateFormat(region, {
        timeZone: 'UTC',
        ...options,
        ...(day.slice(0, 4) === now.slice(0, 4) ? {} : { year: 'numeric' }),
      });
    const short = (day: string) => write(day, { month, day: 'numeric' }).format(at(day));
    const clock = (time: number, timeZone = deviceZone()) =>
      dateFormat(region, { timeZone, hour: 'numeric', minute: '2-digit' }).format(time);
    /** Chinese, Japanese and Korean put no comma between a day and a time. */
    const onDay = (day: string, time: string) =>
      day + (/^(zh|ja|ko)/.test(locale) ? ' ' : ', ') + time;
    const dayOf = (time: number, zone?: string) => today(zone, new Date(time));
    const range = (from: string, to: string) => {
      if (from === to) return short(from);
      const format = write(from, { month, day: 'numeric' });
      if (!locale.startsWith('zh')) return format.formatRange(at(from), at(to));
      // Chinese ranges come out as 12/21 - 12/27, so two written dates are joined instead.
      const end = from.slice(0, 7) === to.slice(0, 7) ? { day: 'numeric' as const } : undefined;
      return `${short(from)}–${end ? dateFormat(region, { timeZone: 'UTC', ...end }).format(at(to)) : short(to)}`;
    };
    const fact = (fact: Fact): string => {
      if ('words' in fact) return fact.words;
      if ('day' in fact)
        return fact.to ? range(fact.day, fact.to) : (days.relative(fact.day) ?? short(fact.day));
      if ('time' in fact) {
        const time = Date.parse(fact.time);
        if (Number.isNaN(time)) return '';
        const day = dayOf(time, fact.zone);
        // Today is another day in Kyoto, where the plan is.
        const ahead = daysBetween(today(fact.zone), day);
        const near = ({ [-1]: 'yesterday', 0: 'today', 1: 'tomorrow' } as const)[ahead as 0];
        const plain = Math.abs(ahead) < 300 ? days.short(day) : short(day);
        return onDay(near ? t(`common.${near}`) : plain, clock(time, fact.zone));
      }
      if ('minutes' in fact) return t('fact.minutes', { minutes: fact.minutes });
      return new Intl.NumberFormat(region, { style: 'currency', currency: fact.currency }).format(
        fact.amount,
      );
    };
    return {
      dayOf,
      range,
      /** 3:20 PM today, a weekday this week, and a date before that. */
      when(time: number) {
        const day = dayOf(time);
        const ago = daysBetween(day, now);
        if (ago <= 0) return clock(time);
        if (ago === 1) return t('common.yesterday');
        if (ago < 7) return dateFormat(region, { weekday: 'long' }).format(time);
        return short(day);
      },
      /** For a line of its own. */
      moment(time: number) {
        const day = dayOf(time);
        return onDay(days.relative(day) ?? short(day), clock(time));
      },
      clock,
      /** Today or a day after it in full, for a note that is read in years. */
      date: (ahead: number) =>
        dateFormat(region, { dateStyle: 'long', timeZone: 'UTC' }).format(at(addDays(now, ahead))),
      day: (day: string) => days.relative(day) ?? short(day),
      kind: (thing: Pick<Thing, 'kind'>) => t(`kind.${thing.kind}`),
      name: ({ title, kind }: Pick<Thing, 'kind' | 'title'>) => title || t(`kind.${kind}`),
      /** The month in full, such as May 2026, for the search. */
      month({ facts }: Thing) {
        const day = facts
          .map((one) => ('day' in one ? one.day : 'time' in one ? one.time : ''))
          .find(Boolean);
        return day && !Number.isNaN(Date.parse(day))
          ? dateFormat(region, { month: 'long', year: 'numeric' }).format(at(day))
          : '';
      },
      /** For a thing that has no facts of its own. */
      changed: ({ record }: Thing) => short(dayOf(Date.parse(record.createdAt) || Date.now())),
      facts: ({ facts }: Thing) => facts.map(fact).filter(Boolean),
      /** How far along a trip is. */
      phase({ from, to, timeZone }: Trip) {
        const now = today(timeZone);
        if (!from || to < now) return undefined;
        const ahead = daysBetween(now, from);
        return ahead > 0
          ? t('trip.ahead', { days: ahead })
          : t('trip.on', { day: 1 - ahead, of: daysBetween(from, to) + 1 });
      },
    };
  }, [t, locale, region, days]);
}
export type Words = ReturnType<typeof useWords>;
