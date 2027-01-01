import { useTranslations } from '@tupa/app-web/i18n';
import { addDays, dayRange } from '@tupa/app-web/time';
import { calm, Grow, IconButton } from '@tupa/controls';
import { useLayoutEffect, useRef, useState } from 'react';
import { isDone, rhythmOn, stateOf, weekOf, type Habit } from '../core/model';
import { useKept } from './keep';
import { useWords } from './words';

const monthBeside = (month: string, by: number) => {
  const date = new Date(`${month}-01`);
  date.setUTCMonth(date.getUTCMonth() + by);
  return date.toISOString().slice(0, 7);
};

/** A month in windows. A touch on a day says that it was done, or takes that back. */
export function Calendar({ habit }: { habit: Habit }) {
  const t = useTranslations('calendar');
  const { now, weekStart, toggle } = useKept();
  const words = useWords();
  const [month, setMonth] = useState(now.slice(0, 7));
  const first = `${month}-01`;
  const start = weekOf(first, weekStart);
  const end = addDays(`${monthBeside(month, 1)}-01`, -1);
  const grid = useRef<HTMLDivElement>(null);
  const shown = useRef(month);
  useLayoutEffect(() => {
    if (shown.current === month) return;
    const by = month > shown.current ? 1 : -1;
    shown.current = month;
    if (calm()) return;
    grid.current!.animate(
      [
        { opacity: 0, transform: `translateX(${by * 28}px)` },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 300, easing: 'cubic-bezier(0.3, 0.9, 0.25, 1)' },
    );
  }, [month]);
  return (
    <section className="h-calendar">
      <header>
        <h2 className="t-heading" aria-live="polite">
          {words.month(first)}
        </h2>
        <IconButton
          icon="left"
          label={t('before')}
          onClick={() => setMonth(monthBeside(month, -1))}
        />
        <IconButton
          icon="right"
          label={t('after')}
          disabled={month >= now.slice(0, 7)}
          onClick={() => setMonth(monthBeside(month, 1))}
        />
      </header>
      <div className="h-weekdays" aria-hidden="true">
        {dayRange(start, addDays(start, 6)).map((day) => (
          <span key={day}>{words.weekdayOf(day)}</span>
        ))}
      </div>
      <Grow>
        <div ref={grid} className="h-days">
          {dayRange(start, addDays(weekOf(end, weekStart), 6)).map((day) => {
            if (day < first || day > end) return <i key={day} />;
            const state = stateOf(habit, day, now);
            const done = isDone(habit, day);
            const part = (habit.marks.get(day)?.count ?? 0) / rhythmOn(habit, day).count;
            return (
              <button
                key={day}
                type="button"
                // Done on a trip is still done, though the day is left out.
                data-state={done ? 'done' : state}
                data-out={state === 'left-out' || undefined}
                data-today={day === now || undefined}
                aria-pressed={done}
                aria-label={words.long(day)}
                disabled={day > now}
                style={{ '--part': Math.min(1, part) } as object}
                onClick={() => toggle(habit, day, !done)}
              >
                <span>{Number(day.slice(8))}</span>
              </button>
            );
          })}
        </div>
      </Grow>
    </section>
  );
}
