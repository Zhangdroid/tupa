import type { MouseEvent } from 'react';
import { Icon } from '../icon';

export interface AvatarProps {
  /** The person's own name. Without one it shows a figure. */
  name?: string | null | undefined;
  photo?: string | null | undefined;
  /** An emoji in place of the letter. */
  face?: string | undefined;
  /** The soft color behind the face. */
  tint?: 'sky' | 'leaf' | 'warm' | 'lilac' | undefined;
  /** The face looks in from below. For the first time a person sees it. */
  arriving?: boolean | undefined;
}

/** A person: their photo, the face they chose, or the first letter of their name. */
export const Avatar = ({ name, photo, face, tint, arriving }: AvatarProps) => {
  const [letter] = name?.trim() ?? '';
  const shows = photo ? 'photo' : face ? 'face' : 'letter';
  return (
    <span
      className="t-avatar"
      data-shows={shows}
      data-tint={shows === 'face' ? tint : undefined}
      data-arriving={arriving ? '' : undefined}
      aria-hidden="true"
    >
      {/* A new key, so that another face or photo comes in by itself. */}
      {photo ? (
        <img key={photo} src={photo} alt="" />
      ) : (
        <span key={face ?? letter}>{face ?? letter?.toUpperCase() ?? <Icon name="person" />}</span>
      )}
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
      data-stays="face"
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
    <button
      type="button"
      className="t-avatar-button"
      data-stays="face"
      aria-label={label}
      onClick={onClick}
    >
      <Avatar {...avatar} />
    </button>
  );
