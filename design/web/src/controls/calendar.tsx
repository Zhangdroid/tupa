import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { calm, clamp } from '../engine/motion';
import { useControlled } from '../hooks';
import { Icon } from '../icon';
import {
  addDays,
  addMonths,
  daysBetween,
  formatDay,
  isDay,
  shortDay,
  today,
  weekStart,
  weeksOf,
} from './dates';
import { ButtonField } from './field';
import { Popup } from './popup';

const LEAVE = 140;
const SWIPE = 44;

export interface CalendarProps {
  /** A single day, or the first day of a range. */
  start: string;
  /** The last day of a range. */
  end?: string;
  onPick: (day: string) => void;
  /** Shows the range up to the day under the pointer or the focus. */
  onPreview?: (day: string | undefined) => void;
  locale: string;
  min?: string | undefined;
  max?: string | undefined;
  /** Days with a dot, such as the days of a trip. */
  marked?: readonly string[] | undefined;
  /** Takes the focus when it appears. */
  autoFocus?: boolean;
}

/** One month to pick days from. A range grows from its first day to its last. */
export const Calendar = ({
  start,
  end = start,
  onPick,
  onPreview,
  locale,
  min,
  max,
  marked,
  autoFocus = false,
}: CalendarProps) => {
  const isAllowed = (day: string) => (!min || day >= min) && (!max || day <= max);
  const [focused, setFocused] = useState(() => {
    const first = isDay(start) ? start : (marked?.[0] ?? today());
    if (min && first < min) return min;
    return max && first > max ? max : first;
  });
  const [month, setMonth] = useState(focused.slice(0, 7));
  const page = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const direction = useRef(0);
  const shouldFocus = useRef(autoFocus);
  /** The first day takes the focus by itself. Nobody is looking at another range yet. */
  const isOpening = useRef(autoFocus);
  const swipe = useRef<number | null>(null);
  const firstDay = weekStart(locale);
  const weeks = useMemo(() => weeksOf(month, firstDay), [month, firstDay]);
  const now = today();
  const steps = useMemo(() => {
    const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    return { previous: format.format(-1, 'month'), next: format.format(1, 'month') };
  }, [locale]);

  const show = (next: string) => {
    if (next === month) return;
    direction.current = next > month ? 1 : -1;
    const old = page.current;
    if (old && !calm()) {
      // The old month fades out where it was, while the new one arrives.
      const copy = old.cloneNode(true) as HTMLElement;
      copy.setAttribute('aria-hidden', 'true');
      copy.inert = true;
      copy.classList.add('t-month-old');
      old.after(copy);
      copy.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: LEAVE,
        fill: 'forwards',
      }).onfinish = () => copy.remove();
    }
    setMonth(next);
  };
  const step = (count: number) => {
    const next = addMonths(focused, count);
    setFocused(next);
    show(next.slice(0, 7));
  };
  const canGo = (count: number) => {
    const next = addMonths(`${month}-01`, count);
    return count < 0 ? !min || month > min.slice(0, 7) : !max || next <= max;
  };

  useEffect(() => {
    if (!shouldFocus.current) return;
    shouldFocus.current = false;
    page.current
      ?.querySelector<HTMLElement>(`[data-day="${focused}"]`)
      ?.focus({ preventScroll: true });
    isOpening.current = false;
  }, [focused, month]);

  const onKeyDown = (event: KeyboardEvent) => {
    const weekday = (new Date(`${focused}T00:00:00Z`).getUTCDay() - firstDay + 7) % 7;
    const moves: Record<string, () => string> = {
      ArrowLeft: () => addDays(focused, -1),
      ArrowRight: () => addDays(focused, 1),
      ArrowUp: () => addDays(focused, -7),
      ArrowDown: () => addDays(focused, 7),
      Home: () => addDays(focused, -weekday),
      End: () => addDays(focused, 6 - weekday),
      PageUp: () => addMonths(focused, event.shiftKey ? -12 : -1),
      PageDown: () => addMonths(focused, event.shiftKey ? 12 : 1),
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    let next = move();
    if (min && next < min) next = min;
    if (max && next > max) next = max;
    if (next === focused) return;
    shouldFocus.current = true;
    setFocused(next);
    show(next.slice(0, 7));
  };

  const hasRange = isDay(start) && isDay(end) && end > start;
  return (
    <div ref={root} className="t-calendar">
      <div className="t-calendar-head">
        <b aria-live="polite">
          {formatDay(`${month}-01`, locale, { year: 'numeric', month: 'long' })}
        </b>
        <button
          type="button"
          className="t-calendar-step"
          aria-label={steps.previous}
          disabled={!canGo(-1)}
          onClick={() => step(-1)}
        >
          <Icon name="left" />
        </button>
        <button
          type="button"
          className="t-calendar-step"
          aria-label={steps.next}
          disabled={!canGo(1)}
          onClick={() => step(1)}
        >
          <Icon name="right" />
        </button>
      </div>
      <div className="t-calendar-names" aria-hidden="true">
        {weeks[0]?.map((day) => (
          <span key={day}>{formatDay(day, locale, { weekday: 'narrow' })}</span>
        ))}
      </div>
      <div
        className="t-calendar-pages"
        onPointerDown={(event) => {
          swipe.current = event.pointerType === 'mouse' ? null : event.clientX;
        }}
        onPointerCancel={() => {
          swipe.current = null;
        }}
        onPointerMove={(event) => {
          if (swipe.current === null) return;
          const distance = event.clientX - swipe.current;
          if (Math.abs(distance) < SWIPE) return;
          swipe.current = null;
          // The finger left the day it started on, so that day must not be picked.
          event.currentTarget.setPointerCapture(event.pointerId);
          const count = distance < 0 ? 1 : -1;
          if (canGo(count)) step(count);
        }}
        onPointerLeave={() => onPreview?.(undefined)}
      >
        <div
          key={month}
          ref={page}
          role="grid"
          aria-label={formatDay(`${month}-01`, locale, { year: 'numeric', month: 'long' })}
          className="t-month"
          style={{ '--from': `${direction.current * 28}px` } as object}
          onKeyDown={onKeyDown}
        >
          {weeks.map((week) => {
            const first = week[0]!;
            const from = hasRange ? daysBetween(first, start) : 0;
            const to = hasRange ? daysBetween(first, end) : 0;
            const isCovered = hasRange && to >= 0 && from <= 6;
            return (
              <div key={first} role="row" className="t-week">
                <i
                  className="t-range"
                  data-on={isCovered ? '' : undefined}
                  style={
                    {
                      '--a': clamp(from, 0, 6),
                      '--b': 6 - clamp(to, clamp(from, 0, 6), 6),
                    } as object
                  }
                />
                {week.map((day) => {
                  const isEnd = day === start || day === end;
                  return (
                    <button
                      key={day}
                      type="button"
                      role="gridcell"
                      data-day={day}
                      data-outside={day.slice(0, 7) === month ? undefined : ''}
                      data-marked={marked?.includes(day) ? '' : undefined}
                      data-end={isEnd ? '' : undefined}
                      aria-current={day === now ? 'date' : undefined}
                      aria-selected={isEnd || (hasRange && day > start && day < end)}
                      aria-label={formatDay(day, locale, { dateStyle: 'full' })}
                      disabled={!isAllowed(day)}
                      tabIndex={day === focused ? 0 : -1}
                      onClick={() => {
                        setFocused(day);
                        onPick(day);
                      }}
                      onFocus={() => {
                        if (!isOpening.current) onPreview?.(day);
                      }}
                      onPointerEnter={(event) => {
                        if (event.pointerType === 'mouse') onPreview?.(day);
                      }}
                    >
                      <span>{formatDay(day, 'en', { day: 'numeric' })}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/** The line under a calendar or a time. It keeps its height while it has nothing to say. */
export const PopupFooter = ({
  text,
  clearLabel,
  onClear,
}: {
  text?: string | undefined;
  clearLabel?: string | undefined;
  onClear: (() => void) | undefined;
}) => (
  <div className="t-popup-footer">
    <span aria-live="polite">{text}</span>
    {clearLabel && (
      <button type="button" disabled={!onClear} onClick={onClear}>
        {clearLabel}
      </button>
    )}
  </div>
);

interface DateParts {
  locale: string;
  min?: string | undefined;
  max?: string | undefined;
  marked?: readonly string[] | undefined;
  /** Shows a button that empties the field. */
  clearLabel?: string | undefined;
  error?: string | null | undefined;
}

export interface DateFieldProps extends DateParts {
  label: ReactNode;
  /** 'YYYY-MM-DD', or empty. */
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
}

/** A day, picked from a calendar. */
export const DateField = ({
  label,
  value,
  defaultValue = '',
  onValueChange,
  clearLabel,
  error,
  ...calendar
}: DateFieldProps) => {
  const [day, setDay] = useControlled(value, defaultValue, onValueChange);
  const [isOpen, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const pick = (next: string) => {
    setDay(next);
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };
  return (
    <div>
      <ButtonField
        {...{ label, error, isOpen }}
        text={isDay(day) ? shortDay(day, calendar.locale) : ''}
        popup="dialog"
        buttonRef={button}
        onPress={() => setOpen(!isOpen)}
      />
      <Popup
        open={isOpen}
        onClose={() => {
          setOpen(false);
          button.current?.focus({ preventScroll: true });
        }}
        anchor={button}
        minWidth={324}
        role="dialog"
        aria-label={typeof label === 'string' ? label : undefined}
      >
        <Calendar {...calendar} start={day} onPick={pick} autoFocus />
        {clearLabel && (
          <PopupFooter {...{ clearLabel }} onClear={day ? () => pick('') : undefined} />
        )}
      </Popup>
    </div>
  );
};

export interface DateRange {
  /** 'YYYY-MM-DD', or empty. */
  start: string;
  end: string;
}

export interface DateRangeFieldProps extends DateParts {
  startLabel: string;
  endLabel: string;
  value?: DateRange;
  defaultValue?: DateRange;
  onValueChange?: (value: DateRange) => void;
  /** Says how long it is, such as "4 nights". */
  summary?: (start: string, end: string) => string;
}

/** A first and a last day over one calendar. Picking the first moves on to the last. */
export const DateRangeField = ({
  startLabel,
  endLabel,
  value,
  defaultValue = { start: '', end: '' },
  onValueChange,
  summary,
  clearLabel,
  error,
  ...calendar
}: DateRangeFieldProps) => {
  const [range, setRange] = useControlled(value, defaultValue, onValueChange);
  const [part, setPart] = useState<'start' | 'end' | null>(null);
  const [preview, setPreview] = useState<string>();
  const root = useRef<HTMLDivElement>(null);
  const buttons = {
    start: useRef<HTMLButtonElement>(null),
    end: useRef<HTMLButtonElement>(null),
  };
  const lastPart = useRef<'start' | 'end'>('start');
  if (part) lastPart.current = part;
  const { start, end } = range;

  const close = () => {
    setPart(null);
    setPreview(undefined);
    buttons[lastPart.current].current?.focus({ preventScroll: true });
  };
  const pick = (day: string) => {
    setPreview(undefined);
    if (part === 'end' && start && day >= start) {
      setRange({ start, end: day });
      close();
      return;
    }
    // Another first day keeps the length, as a calendar does with an event. A last day before the
    // first one starts again.
    const length = part === 'start' && isDay(start) && isDay(end) ? daysBetween(start, end) : -1;
    setRange({ start: day, end: length < 0 ? '' : addDays(day, length) });
    setPart('end');
  };
  const isPreview = part === 'end' && start && preview && preview >= start;
  const shownEnd = isPreview ? preview : end;
  const text = start && shownEnd ? summary?.(start, shownEnd) : undefined;
  const tile = (name: 'start' | 'end', label: string) => (
    <ButtonField
      label={label}
      text={isDay(range[name]) ? shortDay(range[name], calendar.locale) : ''}
      isOpen={part === name}
      popup="dialog"
      buttonRef={buttons[name]}
      onPress={() => {
        // The last day needs a first one.
        const next = name === 'end' && !start ? 'start' : name;
        if (part === next && part === name) close();
        else setPart(next);
      }}
    />
  );
  return (
    <div className="t-dates" data-invalid={error ? '' : undefined}>
      <div ref={root} className="t-dates-tiles">
        {tile('start', startLabel)}
        {tile('end', endLabel)}
      </div>
      {(error !== undefined || summary) && (
        <p className="t-dates-note" role={error ? 'alert' : undefined}>
          {error || (start && end && summary?.(start, end))}
        </p>
      )}
      <Popup
        open={part !== null}
        onClose={close}
        anchor={root}
        minWidth={324}
        role="dialog"
        aria-label={`${startLabel}, ${endLabel}`}
      >
        <Calendar
          {...calendar}
          start={start}
          {...(shownEnd ? { end: shownEnd } : {})}
          onPick={pick}
          onPreview={setPreview}
          autoFocus
        />
        {(clearLabel || summary) && (
          <PopupFooter
            {...{ text, clearLabel }}
            onClear={
              start || end
                ? () => {
                    setRange({ start: '', end: '' });
                    setPart('start');
                  }
                : undefined
            }
          />
        )}
      </Popup>
    </div>
  );
};
