import { useDays, useLocale, useRegion, useTranslations } from '@tupa/app-web/i18n';
import { daysBetween, today as todayIn } from '@tupa/app-web/time';
import { dateFormat } from '@tupa/schemas/formats';
import { useMemo } from 'react';
import type { TaskInput } from '../core/actions';
import type { Line, Trip } from '../core/model';
import type { Repeat } from '../core/repeat';

/** Days, times and repetitions, written the way this language writes them. */
export function useWords(today: string) {
  const t = useTranslations('line');
  const locale = useLocale();
  const region = useRegion();
  const days = useDays();
  return useMemo(() => {
    const at = (day: string) => new Date(day);
    const weekday = (day: string, width: 'long' | 'short' = 'long') =>
      dateFormat(locale, { timeZone: 'UTC', weekday: width }).format(at(day));
    const clock = (time: string) =>
      dateFormat(region, { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' }).format(
        at(`2026-01-01T${time}Z`),
      );
    const repeat = ({ unit, every, days: some }: Repeat) => {
      if (unit !== 'week' || !some?.length) return t(`repeat.${unit}`, { every });
      const sorted = some.toSorted((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
      if (every === 1 && sorted.join('') === '12345') return t('repeat.workdays');
      // January 4, 2026 is a Sunday.
      const names = sorted.map((day) =>
        weekday(
          `2026-01-${String(4 + day).padStart(2, '0')}`,
          sorted.length > 1 ? 'short' : 'long',
        ),
      );
      const list = new Intl.ListFormat(locale, { type: 'conjunction', style: 'narrow' });
      return t('repeat.days', { every, days: list.format(names) });
    };
    const lead = (count: number) => t('lead', { count });
    const since = (day: string) => {
      const ago = daysBetween(day, today);
      if (ago === 1) return t('yesterday');
      return t('since', { day: ago < 7 ? weekday(day) : days.short(day) });
    };
    return {
      clock,
      weekday,
      repeat,
      lead,
      /** In 3 hours, or 20 minutes ago. */
      until(time: string, now: string) {
        const at = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
        const minutes = at(time) - at(now);
        const format = new Intl.RelativeTimeFormat(locale, { numeric: 'always' });
        const words =
          Math.abs(minutes) < 60
            ? format.format(minutes, 'minute')
            : format.format(Math.round(minutes / 60), 'hour');
        return words[0]!.toLocaleUpperCase(locale) + words.slice(1);
      },
      /** Where a new line stands: tomorrow at 10:00, 3 days before, or any time. */
      place({ day, time, lead: before }: Pick<TaskInput, 'day' | 'time' | 'lead'>) {
        if (before !== undefined) return lead(before);
        const on = day && (days.relative(day) ?? days.short(day));
        return [on, time && clock(time)].filter(Boolean).join(' · ') || t('any');
      },
      short: days.short,
      /** Over the lines of a day. A day of next year says so. */
      day: (day: string) =>
        days.relative(day) ??
        (day.slice(0, 4) === today.slice(0, 4) || daysBetween(today, day) < 60
          ? days.long(day)
          : dateFormat(locale, { timeZone: 'UTC', dateStyle: 'long' }).format(at(day))),
      /** How far away a trip is. */
      phase({ from, to, timeZone }: Trip) {
        if (!from) return undefined;
        const ahead = daysBetween(timeZone ? todayIn(timeZone) : today, from);
        return ahead > 0
          ? t('ahead', { days: ahead })
          : t('on', { day: 1 - ahead, of: daysBetween(from, to) + 1 });
      },
      /** What stands below the words: where a line comes from, since when it waits and how it comes again. */
      about(line: Line, inTrip = false) {
        const overdue = line.day && line.day < today && !line.done ? since(line.day) : undefined;
        const details = [
          !inTrip && line.trip?.title,
          !inTrip && line.box?.note.title,
          line.lead !== undefined && lead(line.lead),
          line.repeat && repeat(line.repeat),
        ].filter(Boolean) as string[];
        return { overdue, details };
      },
    };
  }, [t, locale, region, days, today]);
}
