import { Card, Grow, Icon, type IconName } from '@tupa/controls';
import { createContext, type ReactNode, useContext, useId, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';

/** What `Fold` may stand for. */
export type FoldName = 'data' | 'devices' | 'access' | 'connections' | 'people';

/**
 * A page with room shows the folds as windows in a wall instead of lines: how each of them stands
 * is in sight at once, and what is behind the chosen one appears in one place of the page.
 */
export interface FoldWindows {
  chosen: FoldName | null;
  onChoose: (name: FoldName | null) => void;
  /** Where the content of the chosen one goes. */
  room: HTMLElement | null;
  /** How many things are behind a window. `undefined` when the window goes. */
  onCount: (name: FoldName, count: number | undefined) => void;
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
  children,
}: {
  name: FoldName;
  /** How many there are. Each is one light in a window. */
  count?: number | undefined;
  icon: IconName;
  /** The light in the icon is on while this is in use. */
  lit?: boolean;
  title: string;
  summary?: ReactNode;
  children: ReactNode;
}) => {
  const [open, setOpen] = useState(false);
  const id = useId();
  const windows = useContext(FoldWindowsContext);
  const onCount = windows?.onCount;
  useLayoutEffect(() => {
    if (!onCount) return;
    onCount(name, count);
    return () => onCount(name, undefined);
  }, [count, name, onCount]);
  if (windows) {
    const chosen = windows.chosen === name;
    return (
      <>
        <button
          type="button"
          data-window={name}
          data-first={chosen ? '' : undefined}
          aria-expanded={chosen}
          aria-controls={chosen ? id : undefined}
          onClick={() => windows.onChoose(chosen ? null : name)}
        >
          <span className="t-opening" data-opening>
            <Icon name={icon} />
          </span>
          <span className="t-band" data-band>
            {title}
            <small>
              {/* Longer words make the wall higher, and it follows. */}
              <Grow>{summary}</Grow>
            </small>
          </span>
        </button>
        {chosen &&
          windows.room &&
          createPortal(
            <Card as="section" key={name} id={id} className="ta-window-body" aria-label={title}>
              <h2 className="t-heading">{title}</h2>
              {children}
            </Card>,
            windows.room,
          )}
      </>
    );
  }
  return (
    <section className="ta-fold">
      <h2>
        <button
          type="button"
          className="ta-row"
          data-lit={lit ? '' : undefined}
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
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
