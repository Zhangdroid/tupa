import { hideToast } from '@tupa/controls';
import { createContext, use, useMemo, useState, type ReactNode } from 'react';

interface State {
  chosen: ReadonlySet<string>;
  /** The album that they go into, for someone who came from it to fill it. */
  target?: string | undefined;
}
export interface Choosing extends Partial<State> {
  /** Begins, with nothing or with the photo that was held. */
  start: (ids?: readonly string[], target?: string) => void;
  /** Turns them on or off together. */
  set: (ids: readonly string[], isChosen: boolean) => void;
  stop: () => void;
}
const Context = createContext<Choosing>({ start: () => {}, set: () => {}, stop: () => {} });

/** Several photos at once. While nobody chooses, there is no `chosen`. */
export const useChoosing = () => use(Context);

export function ChoosingProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>();
  const value = useMemo<Choosing>(
    () => ({
      ...state,
      start: (ids = [], target) => {
        // What it says would lie over the strip.
        hideToast();
        setState({ chosen: new Set(ids), target });
      },
      set: (ids, isChosen) =>
        setState((before) => {
          const chosen = new Set(before?.chosen);
          for (const id of ids)
            if (isChosen) chosen.add(id);
            else chosen.delete(id);
          return { ...before, chosen };
        }),
      stop: () => setState(undefined),
    }),
    [state],
  );
  return <Context value={value}>{children}</Context>;
}
