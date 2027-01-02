import { useDays, useLocale, useRegion, useTranslations } from '@tupa/app-web/i18n';
import { today } from '@tupa/app-web/time';
import { dateFormat } from '@tupa/schemas/formats';
import { useMemo } from 'react';
import type { Counted } from '../core/chapters';
import type { Photo } from '../core/model';

/** Days, months and names, written the way this language writes them. */
export function useWords() {
  const t = useTranslations('photo');
  const wall = useTranslations('wall');
  const locale = useLocale();
  const region = useRegion();
  const days = useDays();
  return useMemo(() => {
    const year = today().slice(0, 4);
    const at = (day: string) => new Date(day);
    const write = (options: Intl.DateTimeFormatOptions) =>
      dateFormat(region, { timeZone: 'UTC', ...options });
    const short = locale.startsWith('zh') ? 'long' : 'short';
    const ofYear = (day: string) => (day.startsWith(year) ? {} : { year: 'numeric' as const });
    const list = new Intl.ListFormat(locale, { type: 'conjunction' });
    const words = {
      /** 2 photos and 1 video */
      count: ({ count, films }: Counted) =>
        list.format([
          ...(films < count ? [wall('photos', { count: count - films })] : []),
          ...(films ? [wall('filmCount', { count: films })] : []),
        ]),
      /** March, or March 2024 when that was another year. */
      month: (day: string) => write({ month: 'long', ...ofYear(day) }).format(at(day)),
      monthOnly: (day: string) => write({ month: short }).format(at(day)),
      /** Mar 2 – 8. The year is there when it is not this one. */
      range(from: string, to: string) {
        const format = write({ month: short, day: 'numeric', ...ofYear(from) });
        if (from === to) return format.format(at(from));
        if (!locale.startsWith('zh')) return format.formatRange(at(from), at(to));
        // Chinese ranges come out as 12/21 - 12/27, so two written dates are joined instead.
        const end = from.slice(0, 7) === to.slice(0, 7) ? { day: 'numeric' as const } : undefined;
        const last = end
          ? write(end)
          : write({
              ...{ month: short, day: 'numeric' },
              ...(from.slice(0, 4) === to.slice(0, 4) ? {} : { year: 'numeric' }),
            });
        return `${format.format(at(from))}–${last.format(at(to))}`;
      },
      day: (day: string) =>
        days.relative(day) ??
        write({ weekday: 'long', month: 'long', day: 'numeric', ...ofYear(day) }).format(at(day)),
      /** Inside a sentence, where "Today" would not fit. */
      date: (day: string) =>
        write({ month: 'long', day: 'numeric', ...ofYear(day) }).format(at(day)),
      time: (time: string) =>
        dateFormat(region, { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' }).format(
          new Date(`2000-01-01T${time}:00Z`),
        ),
      /** 0:05 */
      length(seconds: number) {
        const whole = Math.round(seconds);
        return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
      },
      /** What a photo is called for someone who does not see it. */
      name: (photo: Photo) =>
        photo.caption || `${t(photo.isFilm ? 'film' : 'photo')}, ${words.day(photo.day)}`,
    };
    return words;
  }, [t, wall, locale, region, days]);
}
