import { useLocale, useRegion, useTranslations } from '@tupa/app-web/i18n';
import { dateFormat } from '@tupa/schemas/formats';
import { Segmented, SelectField, TextField } from '@tupa/controls';
import { useState, type ReactNode } from 'react';
import { isDay, longestMonth, lunarNames, type Yearly } from '../core/calendar';

interface Draft {
  month: string;
  day: string;
  year: string;
  lunar: boolean;
}

/** A month and a day, and a year for those who know it. */
export function useYearly(first?: Yearly) {
  const [draft, setDraft] = useState<Draft>({
    month: String(first?.month ?? ''),
    day: String(first?.day ?? ''),
    year: String(first?.year ?? ''),
    lunar: first?.lunar ?? false,
  });
  const [error, setError] = useState<'day' | 'year'>();
  const { month, day, year, lunar } = draft;
  const isEmpty = !month && !day && !year;
  const read: Yearly = {
    ...{ month: Number(month), day: Number(day) },
    ...(year && { year: Number(year) }),
    ...(lunar && { lunar }),
  };
  const isRight = Boolean(month && day) && isDay(read);
  return {
    ...{ draft, error, isEmpty },
    value: isRight ? read : undefined,
    set(next: Partial<Draft>) {
      const all = { ...draft, ...next };
      // February has no 31st, and a lunar month at most 30 days.
      const last = all.month ? longestMonth(Number(all.month), all.lunar) : 31;
      if (Number(all.day) > last) all.day = String(last);
      setDraft(all);
      setError(undefined);
    },
    /** Whether it is a day, or nothing where that is allowed. */
    check(isNeeded = false) {
      if (isRight || (isEmpty && !isNeeded)) return true;
      const isDayRight = month && day && isDay({ ...read, year: undefined });
      setError(isDayRight ? 'year' : 'day');
      return false;
    },
  };
}
export type YearlyDraft = ReturnType<typeof useYearly>;

/** Families in China and Korea often keep the lunar day, so there the choice is always in sight. */
const keepsLunar = /^(zh|ko)/;

export function YearlyField({
  label,
  field,
  isWhole = false,
  children,
}: {
  label: string;
  field: YearlyDraft;
  /** Also offers the lunar calendar where few people ask for it. */
  isWhole?: boolean;
  /** What follows from the day, such as the age. */
  children?: ReactNode;
}) {
  const t = useTranslations('birthday');
  const locale = useLocale();
  const region = useRegion();
  const { draft, error } = field;
  const { lunar } = draft;
  const monthName = (month: number) =>
    lunar
      ? locale.startsWith('zh')
        ? lunarNames(month, 1, locale === 'zh-Hant')[0]
        : String(month)
      : dateFormat(locale, { timeZone: 'UTC', month: 'short' }).format(Date.UTC(2024, month - 1));
  const dayName = (day: number) =>
    lunar && locale.startsWith('zh') ? lunarNames(1, day)[1] : String(day);
  const none = { value: '', label: '–' };
  const last = draft.month ? longestMonth(Number(draft.month), lunar) : lunar ? 30 : 31;
  // Each language has its own order of the three.
  const order = dateFormat(region, { year: 'numeric', month: 'long', day: 'numeric' })
    .formatToParts(0)
    .flatMap(({ type }) => (type === 'year' || type === 'month' || type === 'day' ? [type] : []));
  const parts = {
    month: (
      <SelectField
        key="month"
        label={t('month')}
        value={draft.month}
        items={[
          none,
          ...Array.from({ length: 12 }, (_, at) => ({
            value: String(at + 1),
            label: monthName(at + 1),
          })),
        ]}
        onValueChange={(month) => field.set({ month })}
      />
    ),
    day: (
      <SelectField
        key="day"
        label={t('day')}
        value={draft.day}
        items={[
          none,
          ...Array.from({ length: last }, (_, at) => ({
            value: String(at + 1),
            label: dayName(at + 1),
          })),
        ]}
        onValueChange={(day) => field.set({ day })}
      />
    ),
    year: (
      <TextField
        key="year"
        label={t('year')}
        example={t('yearExample')}
        inputMode="numeric"
        maxLength={4}
        autoComplete="off"
        value={draft.year}
        onChange={(event) => field.set({ year: event.target.value.replace(/\D/g, '') })}
      />
    ),
  };
  return (
    <fieldset className="a-choices p-birthday">
      <legend>{label}</legend>
      {(isWhole || lunar || keepsLunar.test(locale)) && (
        <div className="p-calendar">
          <Segmented
            aria-label={t('calendar')}
            value={lunar ? 'lunar' : 'solar'}
            items={[
              { value: 'solar', label: t('solar') },
              { value: 'lunar', label: t('lunar') },
            ]}
            onValueChange={(next) => field.set({ lunar: next === 'lunar' })}
          />
        </div>
      )}
      <div className="p-date" data-order={order.join(' ')}>
        {order.map((part) => parts[part])}
      </div>
      <p role="status" data-error={error ? '' : undefined}>
        {error ? t(`error.${error}`) : children}
      </p>
    </fieldset>
  );
}
