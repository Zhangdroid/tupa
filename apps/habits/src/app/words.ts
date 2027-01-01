import { useDays, useLocale, useRegion, useTranslations } from '@tupa/app-web/i18n';
import { dateFormat } from '@tupa/schemas/formats';
import { useMemo } from 'react';
import { isDue, nextRound, rhythmOn, rowOf, weekFor, type Habit, type Rhythm } from '../core/model';

/** Days, times and rhythms, written the way this language writes them. */
export function useWords() {
  const t = useTranslations('words');
  const locale = useLocale();
  const region = useRegion();
  const days = useDays();
  return useMemo(() => {
    const format = (options: Intl.DateTimeFormatOptions) => {
      const { format } = dateFormat(locale, { timeZone: 'UTC', ...options });
      return (day: string) => format(new Date(day));
    };
    // January 4, 2026 is a Sunday.
    const weekday = (at: number, width: 'long' | 'short' | 'narrow' = 'long') =>
      format({ weekday: width })(`2026-01-0${4 + at}`);
    const clock = dateFormat(region, { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' });
    const often = ({ days: some, times }: Rhythm) => {
      if (times) return t('week', { times });
      const all = some?.join('');
      if (!some || !all) return t('daily');
      if (all === '12345') return t('workdays');
      if (all === '06') return t('weekend');
      const names = some
        .toSorted((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
        .map((day) => weekday(day, some.length > 1 ? 'short' : 'long'));
      return t('days', {
        days: new Intl.ListFormat(locale, { type: 'conjunction', style: 'narrow' }).format(names),
      });
    };
    return {
      weekday,
      weekdayOf: format({ weekday: 'short' }),
      month: format({ month: 'long', year: 'numeric' }),
      short: days.short,
      long: days.long,
      /** Today, yesterday or Monday. */
      day: (day: string) => days.relative(day) ?? format({ weekday: 'long' })(day),
      since: format({ dateStyle: 'medium' }),
      /** Minutes since midnight. Nobody does a thing at 7:08 every day, so it is a round time. */
      clock: (minutes: number) => {
        const round = (Math.round(minutes / 5) * 5) % 1440;
        return clock.format(new Date(Date.UTC(2026, 0, 1, 0, round)));
      },
      rhythm: (rhythm: Rhythm) =>
        [
          // Eight times a day is every day.
          (rhythm.count === 1 || rhythm.days || rhythm.times) && often(rhythm),
          rhythm.count > 1 && t('count', { count: rhythm.count }),
        ]
          .filter(Boolean)
          .join(' · '),
      /** The small line of a habit on a day: how often, and how long it has been going well. */
      about(habit: Habit, day: string, now: string, weekStart: number) {
        const rhythm = rhythmOn(habit, day);
        const done = habit.marks.get(day);
        const row = rowOf(habit, now, weekStart);
        const next = day === now ? nextRound(habit, now, weekStart) : undefined;
        const week =
          rhythm.times && !habit.away.has(day) ? weekFor(habit, day, now, weekStart) : undefined;
        // Good news stands alone, in one line.
        if (next) return [t('next', { count: next })];
        return [
          done?.by && done.count > 0 && habit.source
            ? t(`by.${habit.source}`, { title: done.by })
            : rhythm.count > 1
              ? t('of', { done: done?.count ?? 0, count: rhythm.count })
              : week
                ? isDue(habit, day, now, weekStart)
                  ? t('thisWeek', { done: week.done, of: rhythm.times! })
                  : // Its heading says that it is about the week.
                    t('of', { done: week.done, count: rhythm.times! })
                : often(rhythm),
          row.now > 1 &&
            t(row.unit === 'week' ? 'weeks' : 'row', {
              count: row.now,
              on: rhythm.days ? 'some' : 'all',
            }),
        ].filter(Boolean) as string[];
      },
    };
  }, [t, locale, region, days]);
}
