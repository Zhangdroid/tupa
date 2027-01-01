import { addDays, daysBetween } from '@tupa/app-web/time';
import { lately, stateOf, weekOf, type Habit, type State } from '../core/model';

/** A small arched window, as wide as 6 and as tall as 9. */
const arch = (x: number, y: number, by = 1) =>
  `M${x} ${y + 9 * by}V${y + 3 * by}a${3 * by} ${3 * by} 0 0 1 ${6 * by} 0V${y + 9 * by}z`;

const Sign = ({ state, x, y }: { state: State; x: number; y: number }) =>
  state === 'done' || state === 'missed' || state === 'open' ? (
    <path data-state={state} d={arch(x, y)} />
  ) : (
    <circle data-state={state} cx={x + 3} cy={y + 6} r={state === 'free' ? 0.9 : 0.6} />
  );

/** The last four weeks of a habit in one line, today at the end. */
export function Lately({ habit, now }: { habit: Habit; now: string }) {
  return (
    <svg
      className="h-lately"
      aria-hidden="true"
      viewBox={`-0.5 -0.5 ${lately * 9 - 2} 10`}
      preserveAspectRatio="xMidYMid"
    >
      {Array.from({ length: lately }, (_, at) => {
        const day = addDays(now, at + 1 - lately);
        return <Sign key={day} state={stateOf(habit, day, now)} x={at * 9} y={0} />;
      })}
    </svg>
  );
}

/** A year as a house front: a column for each week. A young habit has fewer and larger ones. */
export function Year({
  habit,
  now,
  weekStart,
  label,
}: {
  habit: Habit;
  now: string;
  weekStart: number;
  label: string;
}) {
  const last = weekOf(now, weekStart);
  const own = daysBetween(weekOf(habit.from, weekStart), last) / 7 + 1;
  const weeks = Math.min(53, own);
  const first = addDays(last, -7 * (weeks - 1));
  const room = Math.max(26, weeks);
  return (
    <svg className="h-year" role="img" aria-label={label} viewBox={`-0.5 -0.5 ${room * 9 - 2} 83`}>
      {Array.from({ length: weeks * 7 }, (_, at) => {
        const day = addDays(first, at);
        if (day > now || day < habit.from) return null;
        return (
          <Sign
            key={day}
            state={stateOf(habit, day, now)}
            x={Math.floor(at / 7) * 9}
            y={(at % 7) * 12}
          />
        );
      })}
    </svg>
  );
}
