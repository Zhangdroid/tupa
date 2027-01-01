import { Icon, type IconName } from '@tupa/controls';
import { createContext, type ReactNode, useContext, useId, useState } from 'react';

/** What `Fold` may stand for. */
export type FoldName = 'data' | 'devices' | 'access' | 'connections' | 'people';

/** Settings keeps one section open and accepts links directly to that section. */
export interface FoldSelection {
  chosen: FoldName | null;
  onChoose: (name: FoldName | null) => void;
}
export const FoldSelectionContext = createContext<FoldSelection | null>(null);

/** Something that people rarely need. One line says how it stands, and a tap opens the rest. */
export const Fold = ({
  name,
  icon,
  lit,
  title,
  summary,
  children,
}: {
  name: FoldName;
  icon: IconName;
  /** The light in the icon is on while this is in use. */
  lit?: boolean;
  title: string;
  summary: string;
  children: ReactNode;
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const id = useId();
  const selection = useContext(FoldSelectionContext);
  const open = selection ? selection.chosen === name : isOpen;
  const toggle = () => (selection ? selection.onChoose(open ? null : name) : setIsOpen(!open));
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
