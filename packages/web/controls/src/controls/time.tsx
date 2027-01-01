import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { useControlled, useGlass, useLatest } from '../hooks';
import { Icon } from '../icon';
import { PopupFooter } from './calendar';
import {
  formatDuration,
  formatTime,
  halfDays,
  minutesOf,
  parseTime,
  timeOf,
  usesHalfDays,
} from './dates';
import { FieldFrame } from './field';
import { moveInGrid, Popup } from './popup';

const DURATIONS = [30, 60, 90, 120, 180];
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const MINUTES = Array.from({ length: 12 }, (_, index) => index * 5);

/** "Hour" and "minute" in the language, so that no app has to pass them. */
const unitName = (unit: 'hour' | 'minute', locale: string) => {
  const name = new Intl.DisplayNames(locale, { type: 'dateTimeField' }).of(unit) ?? '';
  return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
};

const TimePanel = ({
  value,
  from,
  locale,
  onChange,
  onDone,
}: {
  value: string;
  from: string | undefined;
  locale: string;
  onChange: (value: string) => void;
  onDone: () => void;
}) => {
  const minutes = value ? minutesOf(value) : undefined;
  const hour = minutes === undefined ? undefined : Math.floor(minutes / 60);
  const minute = minutes === undefined ? undefined : minutes % 60;
  const isHalf = usesHalfDays(locale);
  const halves = isHalf ? halfDays(locale) : null;
  const step = new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: 'minute',
    unitDisplay: 'long',
    signDisplay: 'always',
  });
  const cell = (
    name: string,
    isOn: boolean,
    onPress: () => void,
    isFirst: boolean,
    label?: string,
  ) => (
    <button
      key={name}
      type="button"
      aria-pressed={isOn}
      aria-label={label}
      tabIndex={isFirst ? 0 : -1}
      onClick={onPress}
    >
      {name}
    </button>
  );
  const hours = (list: number[]) => (
    <div className="t-time-grid" onKeyDown={(event) => moveInGrid(event, 6)}>
      {list.map((value_) =>
        cell(
          String(isHalf ? value_ % 12 || 12 : value_).padStart(isHalf ? 1 : 2, '0'),
          value_ === hour,
          () => onChange(timeOf(value_ * 60 + (minute ?? 0))),
          list.includes(hour ?? -1) ? value_ === hour : value_ === list[0],
          formatTime(timeOf(value_ * 60), locale),
        ),
      )}
    </div>
  );
  const start = from ? minutesOf(from) : undefined;
  return (
    <div className="t-time">
      {start !== undefined && (
        <div className="t-time-durations" onKeyDown={(event) => moveInGrid(event, 5)}>
          {DURATIONS.map((length, index) =>
            cell(
              formatDuration(length, locale),
              timeOf(start + length) === value,
              () => {
                onChange(timeOf(start + length));
                onDone();
              },
              index === 0,
            ),
          )}
        </div>
      )}
      {halves ? (
        halves.map((name, index) => (
          <div key={name} role="group" aria-label={name}>
            <p>{name}</p>
            {hours(HOURS.slice(index * 12, index * 12 + 12))}
          </div>
        ))
      ) : (
        <div role="group" aria-label={unitName('hour', locale)}>
          <p>{unitName('hour', locale)}</p>
          {hours(HOURS)}
        </div>
      )}
      <div role="group" aria-label={unitName('minute', locale)}>
        <p>
          {unitName('minute', locale)}
          {/* The exact minute of a train, also without a keyboard. */}
          {([-1, 1] as const).map((change) => (
            <button
              key={change}
              type="button"
              className="t-time-step"
              aria-label={step.format(change)}
              disabled={minutes === undefined}
              onClick={() => onChange(timeOf((minutes ?? 0) + change))}
            >
              <Icon name={change < 0 ? 'minus' : 'plus'} />
            </button>
          ))}
        </p>
        <div className="t-time-grid" onKeyDown={(event) => moveInGrid(event, 6)}>
          {MINUTES.map((value_) =>
            cell(
              String(value_).padStart(2, '0'),
              value_ === minute,
              () => {
                const base = hour ?? (start === undefined ? 12 : Math.floor(start / 60));
                onChange(timeOf(base * 60 + value_));
                onDone();
              },
              value_ === (minute !== undefined && minute % 5 === 0 ? minute : 0),
            ),
          )}
        </div>
      </div>
    </div>
  );
};

export interface TimeFieldProps {
  label: ReactNode;
  /** 'HH:MM' in 24 hours, or empty. */
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Decides between 12 and 24 hours. */
  locale: string;
  /** The start, for the field with the end. It offers lengths and shows how long it takes. */
  from?: string | undefined;
  /** Shows a button that empties the field. */
  clearLabel?: string | undefined;
  error?: string | null | undefined;
  /** What stands under words that are no time. They stay, so that they can be corrected. */
  unreadable?: string | undefined;
  /** Whether such words stand in the field, so that nobody saves the old time by mistake. */
  onUnreadable?: (isSo: boolean) => void;
}

/** A time. Pick the hour and the minute, or type it: 930, 9:30 and 9pm all work. */
export const TimeField = ({
  label,
  value,
  defaultValue = '',
  onValueChange,
  locale,
  from,
  clearLabel,
  error: problem,
  unreadable,
  onUnreadable,
}: TimeFieldProps) => {
  const [time, setTime] = useControlled(value, defaultValue, onValueChange);
  const [isOpen, setOpen] = useState(false);
  // What is being typed. Null while the field shows the time.
  const [draft, setDraft] = useState<string | null>(null);
  const [isBad, setBad] = useState(false);
  const error = isBad ? unreadable : problem;
  const mark = (isSo: boolean) => {
    if (isSo === isBad) return;
    setBad(isSo);
    onUnreadable?.(isSo);
  };
  const latest = useLatest(onUnreadable);
  // A field that is gone holds nobody up.
  useEffect(() => () => latest.current?.(false), [latest]);
  const [isTouch, setTouch] = useState(false);
  // The time before the first letter tells the half of the day.
  const near = useRef<string>(undefined);
  const read = (text: string) =>
    parseTime(text, usesHalfDays(locale) ? { near: near.current, after: from } : undefined);
  const box = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const messageId = useId();
  useGlass(box, 'field');
  // A phone shows the panel alone, without its keyboard on top.
  useEffect(() => setTouch(matchMedia('(pointer: coarse)').matches), []);

  const change = (next: string) => {
    setDraft(null);
    mark(false);
    setTime(next);
  };
  const commit = () => {
    if (draft === null) return;
    const next = draft.trim() ? read(draft) : '';
    if (next === null && unreadable) return mark(true);
    if (next !== null && next !== time) setTime(next);
    setDraft(null);
  };
  const length = from && time ? (minutesOf(time) - minutesOf(from) + 1440) % 1440 : 0;
  return (
    <div>
      <FieldFrame
        {...{ label, error, messageId }}
        opens={problem === undefined && unreadable !== undefined}
        boxRef={box}
        after={
          length > 0 && (
            <span className="t-field-hint" aria-hidden="true">
              {formatDuration(length, locale)}
            </span>
          )
        }
      >
        <input
          ref={input}
          type="text"
          placeholder=" "
          autoComplete="off"
          inputMode={isTouch ? 'none' : 'text'}
          enterKeyHint="done"
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? messageId : undefined}
          value={draft ?? (time ? formatTime(time, locale) : '')}
          onClick={() => setOpen(true)}
          onFocus={(event) => {
            if (!isTouch) event.target.select();
          }}
          onBlur={commit}
          onChange={(event) => {
            const next = event.target.value;
            if (draft === null) near.current = time;
            setDraft(next);
            mark(false);
            // Short input such as "1" may still become 10 or 15:30.
            const found = next.trim().length > 2 ? read(next) : null;
            if (found && found !== time) setTime(found);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Enter' && (isOpen || draft !== null)) {
              event.preventDefault();
              commit();
              setOpen(false);
            }
            if (event.key !== 'ArrowDown') return;
            event.preventDefault();
            if (isOpen) popup.current?.querySelector<HTMLElement>('button[tabindex="0"]')?.focus();
            else setOpen(true);
          }}
        />
      </FieldFrame>
      <Popup
        open={isOpen}
        onClose={() => {
          if (popup.current?.contains(document.activeElement)) input.current?.focus();
          setOpen(false);
        }}
        anchor={box}
        minWidth={324}
        role="dialog"
        aria-label={typeof label === 'string' ? label : undefined}
        // The field keeps the focus, so typing goes on after a press.
        onMouseDown={(event) => event.preventDefault()}
      >
        <div ref={popup}>
          <TimePanel
            {...{ from, locale }}
            value={time}
            onChange={change}
            onDone={() => {
              if (popup.current?.contains(document.activeElement)) input.current?.focus();
              setOpen(false);
            }}
          />
          {clearLabel && (
            <PopupFooter {...{ clearLabel }} onClear={time ? () => change('') : undefined} />
          )}
        </div>
      </Popup>
    </div>
  );
};
