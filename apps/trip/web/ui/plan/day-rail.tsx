import { useTranslations } from '@tupa/app-web/i18n';
import { useEffect, useRef, useState } from 'react';
import { useFormats } from '../format';
import { openingDay, type TripView } from '../../core/model';
import { today } from '../../core/time';

const sectionOf = (day: string) => document.getElementById(`day-${day}`);
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Brings a day to the top of the screen, and opens it when it was folded up. */
export function showDay(day: string, behavior: ScrollBehavior = 'smooth') {
  const section = sectionOf(day);
  const folded = section?.querySelector('details');
  if (folded) folded.open = true;
  const behind = section?.closest('details');
  if (behind) behind.open = true;
  section?.scrollIntoView({ behavior: calm() ? 'instant' : behavior, block: 'start' });
}

/** Brings a new plan to the middle of the screen, unless it is in full view already. */
export function showPlan(id: string, frames = 30) {
  const plan = document.getElementById(`plan-${id}`);
  if (!plan) {
    // It is drawn a moment after it is saved. On another page it never is.
    if (frames) requestAnimationFrame(() => showPlan(id, frames - 1));
    return;
  }
  for (let fold = plan.closest('details'); fold; fold = fold.parentElement!.closest('details'))
    fold.open = true;
  const { top, bottom } = plan.getBoundingClientRect();
  // The rail of days covers the bottom.
  if (top < 110 || bottom > innerHeight - 170)
    plan.scrollIntoView({ behavior: calm() ? 'instant' : 'smooth', block: 'center' });
}

/** Whether a finished day shows only its line. Nobody reads its plans then. */
const isFolded = (section: HTMLElement) =>
  !!section.closest('details:not([open])') || section.querySelector('details')?.open === false;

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
  const chosen = useRef<string>(undefined);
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
        // Towards the end of the page the line moves down, so that the last days get their turn.
        const rest = document.documentElement.scrollHeight - scrollY - innerHeight;
        const line = Math.max(innerHeight * 0.36, innerHeight - 120 - rest);
        const tops = list.map((item) => sectionOf(item)?.getBoundingClientRect().top ?? Infinity);
        const at = tops.findLastIndex(
          (top, i) => top <= line && !(list[i]! < now && isFolded(sectionOf(list[i]!)!)),
        );
        // A chosen day stays marked until the person scrolls. Before the days begin, today is.
        reading = chosen.current ?? list[at];
        setDay(reading);
        setShown(tops[0]! < innerHeight - 190);
      });
    };
    read();
    const release = () => {
      chosen.current = undefined;
    };
    addEventListener('wheel', release, { passive: true });
    addEventListener('touchmove', release, { passive: true });
    addEventListener('keydown', release);
    addEventListener('scroll', read, { passive: true });
    addEventListener('resize', read);
    return () => {
      reading = undefined;
      cancelAnimationFrame(frame);
      removeEventListener('wheel', release);
      removeEventListener('touchmove', release);
      removeEventListener('keydown', release);
      removeEventListener('scroll', read);
      removeEventListener('resize', read);
    };
  }, [key, now]);

  // Keep the marked day in sight and slide the marker under it.
  const marked = day ?? openingDay(trip);
  useEffect(() => {
    // A trip without dates, or with a single day, has no rail.
    const box = row.current;
    const current = box?.querySelector<HTMLElement>('[aria-current]');
    if (!box || !current) return;
    const place = (behavior: ScrollBehavior) => {
      box.style.setProperty('--at', `${current.offsetLeft}px`);
      box.style.setProperty('--span', `${current.offsetWidth}px`);
      const left = current.offsetLeft - (box.clientWidth - current.offsetWidth) / 2;
      box.scrollTo({ left, behavior });
    };
    const first = !box.style.getPropertyValue('--span');
    place(first || calm() ? 'instant' : 'smooth');
    // The days get another width when a phone turns or a window changes its size.
    let width = box.clientWidth;
    const resized = new ResizeObserver(() => {
      if (width === box.clientWidth) return;
      width = box.clientWidth;
      place('instant');
    });
    resized.observe(box);
    return () => resized.disconnect();
  }, [marked, key]);

  if (days.length < 2) return null;
  return (
    <nav className="day-rail" aria-label={t('days')} data-shown={shown || undefined} inert={!shown}>
      <div ref={row} data-long={days.length > 7 || undefined}>
        <i aria-hidden="true" />
        {days.map((item, index) => (
          <button
            key={item}
            type="button"
            aria-current={item === marked ? 'date' : undefined}
            aria-label={formats.longDay(item)}
            data-today={item === now || undefined}
            data-empty={!trip.days[index]!.stops.length || undefined}
            onClick={() => {
              chosen.current = item;
              // At the end of the page nothing scrolls, and the day has to be marked all the same.
              setDay(item);
              showDay(item);
            }}
          >
            <small>{formats.weekday(item)}</small>
            <b className="t-num">{Number(item.slice(8))}</b>
          </button>
        ))}
      </div>
    </nav>
  );
}
