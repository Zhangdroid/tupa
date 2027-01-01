import { useSession } from '@tupa/app-web/session';
import { useRecords, useSnapshot } from '@tupa/app-web/records';
import { today } from '@tupa/app-web/time';
import { toast } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { tick as tickLine } from '../core/actions';
import { nextOf } from '../core/brief';
import { useReminders } from './remind';
import { useWords } from './words';
import { boardOf, type Board, type Line } from '../core/model';

interface Kept {
  board: Board;
  /** The day it is, such as 2026-12-24. */
  day: string;
  /** What the clock shows, such as 14:05. */
  clock: string;
  tick: (line: Line, done: boolean) => void;
  /** The next thing today that has a time. */
  next: Line | undefined;
  /** Whether what was left has just gone to tomorrow. */
  moved: boolean;
  setMoved: (moved: boolean) => void;
  /** Where other apps show the trip or the note, unless these are only samples in this tab. */
  linked: boolean;
}
const Context = createContext<Kept>(null!);
export const useBoard = () => use(Context);

const clockNow = () => new Date().toTimeString().slice(0, 5);

/** Reads the records once for all screens and sheets, and again when the minute or the day changes. */
export function BoardProvider({ children }: { children: ReactNode }) {
  const t = useTranslations('common');
  const store = useRecords();
  const { records, zones } = useSnapshot();
  const { demo } = useSession();
  const [clock, setClock] = useState(clockNow);
  useEffect(() => {
    const look = () => setClock(clockNow());
    const timer = setInterval(look, 20_000);
    document.addEventListener('visibilitychange', look);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, []);
  const day = today();
  // A line that was ticked here stays where it is for as long as the page is open.
  const [held, setHeld] = useState<{ day: string; keys: ReadonlySet<string> }>(() => ({
    day,
    keys: new Set(),
  }));
  const keys = held.day === day ? held.keys : undefined;
  const board = useMemo(
    () => boardOf(records, zones, day, Date.now(), keys),
    [records, zones, day, keys],
  );
  const words = useWords(day);
  const about = useCallback(
    (line: Line) => {
      const { overdue, details } = words.about(line);
      return [words.clock(line.time!), overdue, ...details].filter(Boolean).join(' · ');
    },
    [words],
  );
  useReminders(board.today, day, clock, about);
  const [movedOn, setMovedOn] = useState('');
  const setMoved = useCallback((moved: boolean) => setMovedOn(moved ? day : ''), [day]);
  const tick = useCallback(
    (line: Line, done: boolean) => {
      setHeld((now) => ({
        day,
        keys: new Set([...(now.day === day ? now.keys : []), line.key]),
      }));
      tickLine(store, line, done, day).catch(() => toast(t('saveFailed')));
    },
    [store, day, t],
  );
  const value = useMemo(
    () => ({
      ...{ board, day, clock, tick, setMoved, linked: !demo },
      ...{ next: nextOf(board, { day, clock }), moved: movedOn === day },
    }),
    [board, day, clock, tick, demo, movedOn, setMoved],
  );
  return <Context value={value}>{children}</Context>;
}
