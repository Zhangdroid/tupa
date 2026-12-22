import { Icon, type IconName } from '@tupa/controls';
import type { ReactNode } from 'react';

/** One line of a settings card: a thing, what is true about it, and what can be done. */
export const Row = ({
  icon,
  lit,
  label,
  detail,
  children,
}: {
  icon?: IconName;
  /** The light in the icon is on while this is in use. */
  lit?: boolean;
  label: ReactNode;
  detail?: ReactNode;
  children?: ReactNode;
}) => (
  <div className="ta-row" data-lit={lit ? '' : undefined}>
    {icon && <Icon name={icon} />}
    <span>
      {label}
      {detail && <small>{detail}</small>}
    </span>
    {children}
  </div>
);
