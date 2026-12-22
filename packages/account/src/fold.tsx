import { Icon, type IconName } from '@tupa/controls';
import { type ReactNode, useId, useState } from 'react';

/** Something that people rarely need. One line says how it stands, and a tap opens the rest. */
export const Fold = ({
  icon,
  lit,
  title,
  summary,
  children,
}: {
  icon: IconName;
  /** The light in the icon is on while this is in use. */
  lit?: boolean;
  title: string;
  summary?: ReactNode;
  children: ReactNode;
}) => {
  const [open, setOpen] = useState(false);
  const id = useId();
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
