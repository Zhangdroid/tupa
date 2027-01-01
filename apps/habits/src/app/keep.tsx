import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords, useSnapshot } from '@tupa/app-web/records';
import { useRegion } from '@tupa/app-web/i18n';
import { useSession } from '@tupa/app-web/session';
import { today } from '@tupa/app-web/time';
import { toast, weekStart } from '@tupa/controls';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { keepSeen, mark } from '../core/actions';
import { readHouse, rhythmOn, type Habit, type House } from '../core/model';

interface Kept {
  house: House;
  /** The day it is, such as 2026-12-24. */
  now: string;
  /** The first day of the week for this person, where 0 is Sunday. */
  weekStart: number;
  /** Sets how often it was done on a day, from what is there at that moment. */
  tick: (habit: Habit, day: string, change: (count: number) => number) => void;
  /** One touch: done, or not after all. */
  toggle: (habit: Habit, day: string, done: boolean) => void;
  /** Whether other apps show the book or the trip, unless these are only samples in this tab. */
  linked: boolean;
}
const Context = createContext<Kept>(null!);
export const useKept = () => use(Context);

const clockNow = () => new Date().toTimeString().slice(0, 5);

/** Reads the records once for all screens and sheets, and again when the day changes. */
export function KeptProvider({ children }: { children: ReactNode }) {
  const t = useTranslations('common');
  const store = useRecords();
  const region = useRegion();
  const { records, zones } = useSnapshot();
  const { demo } = useSession();
  const [now, setNow] = useState(() => today());
  useEffect(() => {
    const look = () => setNow(today());
    const timer = setInterval(look, 20_000);
    document.addEventListener('visibilitychange', look);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, []);
  const house = useMemo(() => readHouse(records, zones, now), [records, zones, now]);
  useEffect(() => {
    const isStored = ({ months }: Habit, day: string) =>
      months.some(({ payload }) => payload.month === day.slice(0, 7) && payload[day] !== undefined);
    const fresh = house.habits.filter((habit) =>
      [...habit.marks].some(([day, { by }]) => by && !isStored(habit, day)),
    );
    if (fresh.length) keepSeen(store, fresh).catch(console.error);
  }, [house, store]);
  const tick = useCallback<Kept['tick']>(
    (habit, day, change) => {
      mark(store, habit, day, change, day === today() ? clockNow() : undefined).catch(() =>
        toast(t('saveFailed')),
      );
    },
    [store, t],
  );
  const toggle = useCallback<Kept['toggle']>(
    (habit, day, done) => tick(habit, day, () => (done ? rhythmOn(habit, day).count : 0)),
    [tick],
  );
  const value = useMemo(
    () => ({ house, now, tick, toggle, linked: !demo, weekStart: weekStart(region) }),
    [house, now, tick, toggle, demo, region],
  );
  return <Context value={value}>{children}</Context>;
}
