import { Icon, calm, usePrefersDark } from '@tupa/controls';
import { Wall } from '@tupa/scenes/wall';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Day } from '../core/model';

const step = 130;

/**
 * The house of the last seven days: a window for each, with a small light for everything that the day
 * asked for. The days below it say the same in words.
 */
export function House({
  days,
  onChoose,
}: {
  days: readonly Day[];
  onChoose: (day: string) => void;
}) {
  const dark = usePrefersDark();
  const [near, setNear] = useState(-1);
  const today = days.at(-1)!;
  const isFull = today.of > 0 && today.done >= today.of;
  // The last one of today sends the light once through the whole house.
  const [at, setAt] = useState(Infinity);
  const before = useRef({ isFull, day: today.day });
  useEffect(() => {
    const was = before.current;
    before.current = { isFull, day: today.day };
    if (!isFull || was.isFull || was.day !== today.day || calm()) return;
    let window = 0;
    setAt(0);
    const timer = setInterval(() => {
      window++;
      setAt(window < days.length ? window : Infinity);
      if (window >= days.length) clearInterval(timer);
    }, step);
    return () => {
      clearInterval(timer);
      setAt(Infinity);
    };
  }, [isFull, today.day, days.length]);

  const isLeft = ({ trip }: Day) => Boolean(trip && !trip.counts);
  const key = days
    .map((day) => [isLeft(day) ? 0 : Math.min(day.of, 12), day.of ? day.done / day.of : 0].join())
    .join(';');
  const [lamps, things, bright] = useMemo(() => {
    const all = key.split(';').map((one) => one.split(',').map(Number) as [number, number]);
    return [
      all.map(([, share], window) => {
        if (at < Infinity) return window <= at ? 1 : 0.12;
        return Math.max(share >= 1 ? 1 : 0.14 + share * 0.4, window === near ? 0.7 : 0);
      }),
      all.map(([count]) => count),
      all.map(([, share]) => share),
    ];
  }, [key, near, at]);
  return (
    <Wall className="h-house" dark={dark} lamps={lamps} things={things} bright={bright}>
      <div
        className="t-arches"
        aria-hidden="true"
        style={{ '--across': days.length } as CSSProperties}
        onPointerLeave={() => setNear(-1)}
      >
        {days.map((day, window) => (
          <button
            key={day.day}
            type="button"
            tabIndex={-1}
            // The same day stands below it, as an ordinary choice.
            aria-label={String(Number(day.day.slice(8)))}
            onClick={() => onChoose(day.day)}
            onPointerEnter={({ pointerType }) => pointerType === 'mouse' && setNear(window)}
          >
            <span className="t-opening" data-opening>
              {isLeft(day) && <Icon name="suitcase" />}
            </span>
          </button>
        ))}
      </div>
    </Wall>
  );
}

/** The same house before the first habit: only the window of today has a little light. */
export function EmptyHouse({ days }: { days: readonly string[] }) {
  return (
    <Wall className="h-house" dark={usePrefersDark()} lamps={waiting}>
      <div
        className="t-arches"
        aria-hidden="true"
        style={{ '--across': days.length } as CSSProperties}
      >
        {days.map((day) => (
          <div key={day}>
            <span className="t-opening" data-opening />
          </div>
        ))}
      </div>
    </Wall>
  );
}
const waiting = [0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.85];

/** One window with a small light for each of the last days, as many shining as were kept. */
export function OwnWindow({ done, of, lit }: { done: number; of: number; lit: boolean }) {
  const things = useMemo(() => [of], [of]);
  const bright = useMemo(() => [of ? done / of : 0], [done, of]);
  return (
    <Wall
      className="h-own"
      dark={usePrefersDark()}
      lamps={lit ? on : off}
      things={things}
      bright={bright}
    >
      <div className="t-arches" aria-hidden="true" style={{ '--across': 1 } as CSSProperties}>
        <div>
          <span className="t-opening" data-opening />
        </div>
      </div>
    </Wall>
  );
}
const [on, off] = [[1], [0.3]];
