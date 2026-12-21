import { useEffect, useRef } from 'react';
import { useFormats } from '../app/format';
import type { TripView } from '../core/model';
import { today } from '../core/time';

/** Every day of the trip in one row. It scrolls sideways when the trip is long. */
export function DayStrip({
  trip,
  day,
  label,
  onChange,
}: {
  trip: TripView;
  day: string;
  label: string;
  onChange: (day: string) => void;
}) {
  const formats = useFormats();
  const strip = useRef<HTMLDivElement>(null);
  const now = today(trip.timeZone);

  // Keep the chosen day in view and slide the marker under it.
  useEffect(() => {
    const row = strip.current!;
    const place = (behavior: ScrollBehavior) => {
      const chosen = row.querySelector<HTMLElement>('[aria-checked="true"]');
      if (!chosen) return;
      row.style.setProperty('--x', `${chosen.offsetLeft}px`);
      row.style.setProperty('--w', `${chosen.offsetWidth}px`);
      const left = chosen.offsetLeft - (row.clientWidth - chosen.offsetWidth) / 2;
      row.scrollTo({ left, behavior });
    };
    place(row.style.getPropertyValue('--w') ? 'smooth' : 'instant');
    const observer = new ResizeObserver(() => place('instant'));
    observer.observe(row);
    return () => observer.disconnect();
  }, [day, trip.days.length]);

  const move = (event: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const index = trip.days.findIndex((item) => item.day === day) + step;
    const next = trip.days[index];
    if (!next) return;
    onChange(next.day);
    strip.current!.querySelectorAll<HTMLElement>('[role=radio]')[index]!.focus();
  };

  return (
    <div className="day-strip" ref={strip} role="radiogroup" aria-label={label} onKeyDown={move}>
      <i className="day-marker" aria-hidden="true" />
      {trip.days.map((item) => (
        <button
          key={item.day}
          type="button"
          role="radio"
          aria-checked={item.day === day}
          tabIndex={item.day === day ? 0 : -1}
          aria-label={formats.longDay(item.day)}
          data-today={item.day === now || undefined}
          data-empty={!item.stops.length || undefined}
          onClick={() => onChange(item.day)}
        >
          <small>{formats.weekday(item.day)}</small>
          <b className="t-num">{Number(item.day.slice(8))}</b>
        </button>
      ))}
    </div>
  );
}
