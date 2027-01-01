import type { InstalledApp } from '@tupa/app-web/apps';
import { useLanguage } from '../preferences';
import { useRegion } from '@tupa/account/react';
import type { CloudRecord } from '@tupa/schemas';
import type { InventoryItem } from '@tupa/schemas/inventory';
import { dateFormat, numberFormat } from '@tupa/schemas/formats';
import { useMemo } from 'react';
import { readable, titleOf, type Fact } from './facts';
import { appOf, type Kind } from './kinds';
import { useDataMessages } from './messages';
import type { Reader } from './readers';

/**
 * What the clock on the wall showed there, written as if that place were on UTC. Nothing for a time
 * that does not say where it belongs.
 */
const wallClock = (time: unknown) =>
  typeof time === 'string' && /T.*[+-]\d\d:\d\d$/.test(time) ? time.slice(0, -6) + 'Z' : undefined;

const day = 24 * 60 * 60 * 1000;
const steps = [
  ['minute', 60_000, 60],
  ['hour', 60 * 60_000, 24],
  ['day', day, 30],
] as const;

/** Everything on these pages that is written: names, days, sizes and amounts. */
export function useWords(apps: readonly InstalledApp[]) {
  const language = useLanguage();
  const region = useRegion(language);
  const text = useDataMessages();
  return useMemo(() => {
    const common: Record<string, string> = text.word;
    const word = (name: string) => common[name] ?? readable(name);
    const month = language.startsWith('zh') ? 'long' : 'short';
    const appName = (id: string) => {
      const app = apps.find(({ path }) => `app.${path}` === id || `tupa.${path}` === id);
      return app ? (app.names?.[language] ?? app.name) : readable(id.split('.').at(-1)!);
    };
    const date = (at: string | number, timeZone?: 'UTC') => {
      const value = new Date(at);
      const year = timeZone ? value.getUTCFullYear() : value.getFullYear();
      const thisYear = year === new Date().getFullYear();
      return dateFormat(region, {
        ...(timeZone ? { timeZone } : {}),
        month,
        day: 'numeric',
        ...(thisYear ? {} : { year: 'numeric' }),
      }).format(value);
    };
    const moment = (at: string | number, timeZone?: string) =>
      dateFormat(region, {
        ...(timeZone ? { timeZone } : {}),
        year: 'numeric',
        month,
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      }).format(new Date(at));
    // An app of someone else may call it "item". The name of the app says more.
    const typeName = (type: string) => {
      const name = type.split('.').at(-1)!;
      const app = common[name] ? undefined : appOf(type);
      return app ? appName(app) : word(name);
    };
    const plainDay = (value: string) =>
      dateFormat(region, { year: 'numeric', month, day: 'numeric', timeZone: 'UTC' }).format(
        new Date(value),
      );
    /** What an app keeps for a month, such as 2026-12, is known by it. */
    const wholeMonth = ({ payload: { month } }: CloudRecord) =>
      typeof month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(month)
        ? dateFormat(region, { year: 'numeric', month: 'long', timeZone: 'UTC' }).format(
            new Date(month),
          )
        : undefined;
    /** When a trip is, which its line in a list would not say, because it stands where it last changed. */
    const daysOf = ({ payload }: InventoryItem['record']) => {
      const { startDay, endDay = startDay } =
        (payload as { tripV1?: { startDay?: string; endDay?: string } }).tripV1 ?? {};
      if (!startDay || !endDay) return undefined;
      const [from, to] = [date(startDay, 'UTC'), date(endDay, 'UTC')];
      if (from === to) return from;
      // Chinese and Japanese would become 12/24 – 12/30 in the hands of the browser.
      const sign = month === 'long' ? '–' : language.startsWith('ja') ? '～' : undefined;
      if (sign) {
        const part =
          startDay.slice(0, 7) === endDay.slice(0, 7)
            ? /^.*[年月]/
            : startDay.slice(0, 4) === endDay.slice(0, 4)
              ? /^.*年/
              : '';
        return from + sign + to.replace(part, '');
      }
      const thisYear = endDay.slice(0, 4) === String(new Date().getFullYear());
      return dateFormat(region, {
        month,
        day: 'numeric',
        timeZone: 'UTC',
        ...(thisYear ? {} : { year: 'numeric' }),
      }).formatRange(new Date(startDay), new Date(endDay));
    };
    const reader = ({ name, kind, id }: Reader) =>
      kind === 'token'
        ? text.token
        : kind === 'link'
          ? text.link
          : name === undefined || name === id
            ? appName(id)
            : name;
    return {
      text,
      language,
      gap: text.gap,
      /** Between short names in a row, where a sentence would be too long. */
      comma: /^(zh|ja)/.test(language) ? '、' : ', ',
      word,
      date,
      /** The day of a thing, or when it was deleted. A photo has the day of the place it shows. */
      daysOf,
      dayOf({ record, occurred }: InventoryItem) {
        const there = record.deleted ? undefined : wallClock(record.payload.takenAt);
        // An expense and a trip have a day and no hour, so it is the same day everywhere.
        const { purchase, repayment, reversal, tripV1 } = record.payload as Record<
          string,
          { day?: string; startDay?: string }
        >;
        const day = (purchase ?? repayment ?? reversal)?.day ?? tripV1?.startDay;
        if (day && !record.deleted) return date(day, 'UTC');
        return there ? date(there, 'UTC') : date(occurred);
      },
      moment,
      appName,
      typeName,
      kind: ({ id }: Pick<Kind, 'id'>) =>
        id.startsWith('app:') ? appName(id.slice(4)) : text.kind[id as keyof typeof text.kind],
      /** What a person calls it, or what it is when it has no name. */
      title: (record: CloudRecord) =>
        titleOf(record) ?? wholeMonth(record) ?? typeName(record.type),
      ago(at: number) {
        const passed = Math.max(0, Date.now() - at);
        if (passed < 60_000) return text.justNow;
        const relative = new Intl.RelativeTimeFormat(region, { numeric: 'auto' });
        const step = steps.find(([, size, count]) => passed < size * count);
        return step ? relative.format(-Math.floor(passed / step[1]), step[0]) : plainDate(at);
      },
      bytes(count: number) {
        const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'];
        const step = count < 1000 ? 0 : Math.min(4, Math.floor(Math.log10(count) / 3));
        const value = count / 1000 ** step;
        const written = numberFormat(region, {
          style: 'unit',
          unit: units[step]!,
          unitDisplay: step ? 'short' : 'long',
          maximumFractionDigits: value < 10 && step ? 1 : 0,
        }).format(value);
        // The unit never stands alone on the next line.
        return written.replaceAll(' ', '\u00a0');
      },
      list: (names: readonly string[]) =>
        new Intl.ListFormat(region, { type: 'conjunction' })
          .formatToParts(new Set(names))
          .map(({ value }) => (value === '和' ? ' 和 ' : value))
          .join(''),
      reader,
      /** Their names for a sentence. Links come last, where their words stand inside it. */
      readers(all: readonly Reader[]) {
        const links = all.some(({ kind }) => kind === 'link');
        const known = [...new Set(all.filter(({ kind }) => kind !== 'link').map(reader))];
        const link = known.length
          ? text.link.charAt(0).toLowerCase() + text.link.slice(1)
          : text.link;
        return links ? [...known, link] : known;
      },
      /** `Itinerary, place` for a field inside another. Wrappers for a version say nothing. */
      field: ({ path }: Fact) => word(path.at(-1)!),
      value(
        { path, value }: Fact,
        currency?: string,
        /** Where it happens. A dinner in Kyoto is at six there, wherever the reader is. */
        zones: { timeZone?: string | undefined; endTimeZone?: string | undefined } = {},
      ) {
        const name = path.at(-1)!;
        if (typeof value === 'boolean') return value ? text.yes : text.no;
        if (typeof value === 'number') {
          if (name === 'amount' && currency)
            return numberFormat(region, { style: 'currency', currency }).format(value);
          if (/minor$/i.test(name) && currency) {
            const format = numberFormat(region, { style: 'currency', currency });
            const { maximumFractionDigits = 2 } = format.resolvedOptions();
            return format.format(value / 10 ** maximumFractionDigits);
          }
          return numberFormat(region, { maximumFractionDigits: 6 }).format(value);
        }
        if ((name === 'kind' || name === 'status') && common[value]) return common[value];
        if (/^currency$/i.test(name) || /timeZone$/i.test(name)) return named(name, value);
        if (name === 'mime')
          return value === 'text/plain' ? 'TXT' : value.split('/').at(-1)!.toUpperCase();
        const there = name === 'takenAt' && wallClock(value);
        if (there) return moment(there, 'UTC');
        if (/^\d{4}-\d\d-\d\d$/.test(value)) return plainDay(value);
        if (/^\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:\d\d)$/.test(value))
          return moment(value, name === 'end' ? zones.endTimeZone : zones.timeZone);
        return value;
      },
    };
    /** "Japan Time" for `Asia/Tokyo`, and "Japanese Yen" for `JPY`. */
    function named(name: string, value: string) {
      try {
        if (/^currency$/i.test(name))
          return new Intl.DisplayNames([language], { type: 'currency' }).of(value) ?? value;
        const parts = new Intl.DateTimeFormat(language, {
          timeZone: value,
          timeZoneName: 'longGeneric',
        }).formatToParts();
        return parts.find(({ type }) => type === 'timeZoneName')?.value ?? value;
      } catch {
        return value;
      }
    }
    function plainDate(at: number) {
      return dateFormat(region, { year: 'numeric', month, day: 'numeric' }).format(new Date(at));
    }
  }, [apps, language, region, text]);
}
export type Words = ReturnType<typeof useWords>;
