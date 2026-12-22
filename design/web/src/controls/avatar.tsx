import type { MouseEvent } from 'react';
import { Icon } from '../icon';

export interface AvatarProps {
  /** The person's own name. Without one it shows a figure. */
  name?: string | null | undefined;
  photo?: string | null | undefined;
}

/** A person: their photo, or the first letter of their name. */
export const Avatar = ({ name, photo }: AvatarProps) => {
  const [letter] = name?.trim() ?? '';
  return (
    <span className="t-avatar" aria-hidden="true">
      {photo ? <img src={photo} alt="" /> : (letter?.toUpperCase() ?? <Icon name="person" />)}
    </span>
  );
};

export interface AvatarButtonProps extends AvatarProps {
  /** What it opens, such as "Settings". */
  label: string;
  /** Makes it a link. With `onClick` as well, a plain click stays in the app. */
  href?: string;
  onClick?: () => void;
}

/** Stands at the top right of every app and opens the settings. */
export const AvatarButton = ({ label, href, onClick, ...avatar }: AvatarButtonProps) =>
  href ? (
    <a
      className="t-avatar-button"
      href={href}
      aria-label={label}
      onClick={(event: MouseEvent) => {
        if (!onClick || event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
        event.preventDefault();
        onClick();
      }}
    >
      <Avatar {...avatar} />
    </a>
  ) : (
    <button type="button" className="t-avatar-button" aria-label={label} onClick={onClick}>
      <Avatar {...avatar} />
    </button>
  );
