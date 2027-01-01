import { Icon, type IconName } from '@tupa/controls';
import { createContext, type ReactNode, useContext, useId, useLayoutEffect, useState } from 'react';

/** What `Fold` may stand for. */
export type FoldName = 'data' | 'devices' | 'access' | 'connections' | 'people';

/** How something folded stands, for its window. */
export interface FoldState {
  icon: IconName;
  title: string;
  /** A few words, as a window is narrow. */
  summary: string;
  /** How many things are behind it. */
  count: number;
}

/**
 * A page with room also shows the folds as windows in a wall, so that how each of them stands is in
 * sight at once. The lines stay the ordinary way: a window opens the line of the same name.
 */
export interface FoldWindows {
  chosen: FoldName | null;
  onChoose: (name: FoldName | null) => void;
  /** Tells what the window shows. `undefined` when the line goes. */
  onState: (name: FoldName, state: FoldState | undefined) => void;
}
export const FoldWindowsContext = createContext<FoldWindows | null>(null);

/** Something that people rarely need. One line says how it stands, and a tap opens the rest. */
export const Fold = ({
  name,
  count = 0,
  icon,
  lit,
  title,
  summary,
  inShort,
  children,
}: {
  name: FoldName;
  /** How many there are. Each is one light in its window. */
  count?: number | undefined;
  icon: IconName;
  /** The light in the icon is on while this is in use. */
  lit?: boolean;
  title: string;
  summary: string;
  /** The same in fewer words, for a narrow window. */
  inShort?: string;
  children: ReactNode;
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const id = useId();
  const windows = useContext(FoldWindowsContext);
  const onState = windows?.onState;
  const words = inShort ?? summary;
  useLayoutEffect(() => {
    if (!onState) return;
    onState(name, { icon, title, summary: words, count });
    return () => onState(name, undefined);
  }, [count, icon, name, onState, title, words]);
  const open = windows ? windows.chosen === name : isOpen;
  const toggle = () => (windows ? windows.onChoose(open ? null : name) : setIsOpen(!open));
  return (
    <section className="ta-fold">
      <h2>
        <button
          type="button"
          className="ta-row"
          data-lit={lit ? '' : undefined}
          aria-expanded={open}
          aria-controls={id}
          onClick={toggle}
        >
          <Icon name={icon} />
          <span>
            {title}
            <small>{summary}</small>
          </span>
          <Icon name="down" />
        </button>
      </h2>
      {/* The card grows and what is new fades in by itself. */}
      {open && (
        <div id={id} className="ta-fold-body">
          {children}
        </div>
      )}
    </section>
  );
};
