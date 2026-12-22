import { useTranslations } from '@tupa/app-web/i18n';
import { useEffect, useRef, useState } from 'react';
import { useFormats } from '../app/format';
import { openingDay, type TripView } from '../core/model';
import { today } from '../core/time';

const sectionOf = (day: string) => document.getElementById(`day-${day}`);
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Brings a day to the top of the screen, and opens it when it was folded up. */
export function showDay(day: string, behavior: ScrollBehavior = 'smooth') {
  const section = sectionOf(day);
  const folded = section?.querySelector<HTMLDetailsElement>('details');
  if (folded) folded.open = true;
  section?.scrollIntoView({ behavior: calm() ? 'instant' : behavior, block: 'start' });
}

/** The day that is being read. A new plan goes there. */
let reading: string | undefined;
export const dayInView = (trip: TripView) =>
  trip.days.some(({ day }) => day === reading) ? reading : openingDay(trip);

/**
 * The days of the trip, floating over the timeline. The marker follows the scroll, and a day takes
 * the page there.
 */
export function DayRail({ trip }: { trip: TripView }) {
  const t = useTranslations('trip');
  const formats = useFormats();
  const row = useRef<HTMLDivElement>(null);
  const [day, setDay] = useState(() => openingDay(trip));
  const [shown, setShown] = useState(false);
  const now = today(trip.timeZone);
  const days = trip.days.map((item) => item.day);
  const key = days.join();

  useEffect(() => {
    let frame = 0;
    const read = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const list = key.split(',');
        const line = innerHeight * 0.36;
        const tops = list.map((item) => sectionOf(item)?.getBoundingClientRect().top ?? Infinity);
        const at = tops.findLastIndex((top) => top <= line);
        // At the end of the page the last day may be too short to reach the line.
        const end = scrollY > 0 && scrollY + innerHeight >= document.body.scrollHeight - 4;
        reading = list[end ? list.length - 1 : Math.max(0, at)];
        // Before the days begin, the one that matters today is marked.
        setDay(at < 0 ? undefined : reading);
        if (at < 0) reading = undefined;
        setShown(tops[0]! < innerHeight - 190);
      });
    };
    read();
    addEventListener('scroll', read, { passive: true });
    addEventListener('resize', read);
    return () => {
      reading = undefined;
      cancelAnimationFrame(frame);
      removeEventListener('scroll', read);
      removeEventListener('resize', read);
    };
  }, [key]);

  // Keep the marked day in sight and slide the marker under it.
  const marked = day ?? openingDay(trip);
  useEffect(() => {
    const box = row.current!;
    const chosen = box.querySelector<HTMLElement>('[aria-current]');
    if (!chosen) return;
    const first = !box.style.getPropertyValue('--span');
    box.style.setProperty('--at', `${chosen.offsetLeft}px`);
    box.style.setProperty('--span', `${chosen.offsetWidth}px`);
    const left = chosen.offsetLeft - (box.clientWidth - chosen.offsetWidth) / 2;
    box.scrollTo({ left, behavior: first || calm() ? 'instant' : 'smooth' });
  }, [marked, key]);

  if (days.length < 2) return null;
  return (
    <nav className="day-rail" aria-label={t('days')} data-shown={shown || undefined} inert={!shown}>
      <div ref={row}>
        <i aria-hidden="true" />
        {days.map((item, index) => (
          <button
            key={item}
            type="button"
            aria-current={item === marked ? 'date' : undefined}
            aria-label={formats.longDay(item)}
            data-today={item === now || undefined}
            data-empty={!trip.days[index]!.stops.length || undefined}
            onClick={() => showDay(item)}
          >
            <small>{formats.weekday(item)}</small>
            <b className="t-num">{Number(item.slice(8))}</b>
          </button>
        ))}
      </div>
    </nav>
  );
}
