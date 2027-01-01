import { useFile } from '../photos/own';
import { useOwnLook } from '@tupa/account/react';
import { Button } from '@tupa/controls';
import { type ReactNode, useState } from 'react';
import { useTranslations } from '../../core/i18n';
import { useSnapshot } from '../../core/records';

/**
 * The class for content that changes inside a page, such as the plans of another day. It is empty at
 * first, because the page itself already has an entrance.
 */
export function useArrival(key: string | undefined) {
  const [first] = useState(key);
  const [changed, setChanged] = useState(false);
  if (key !== first && !changed) setChanged(true);
  return changed ? 'arrive' : '';
}

/** An address inside a text, without the full stop or the bracket after it. */
const address = /https?:\/\/[^\s<>"“”「」《》，。；！？、（）]+/gu;

/** What someone wrote, with every web address in it as a link. A long one shows where it leads. */
export function Linked({ children }: { children: string }) {
  const parts: ReactNode[] = [];
  let from = 0;
  for (const { 0: match, index } of children.matchAll(address)) {
    const found = match.replace(/[.,;:!?)\]'’]+$/u, '');
    if (!URL.canParse(found)) continue;
    const { host, pathname, search, hash } = new URL(found);
    const isShort = pathname + search + hash === '/';
    parts.push(
      children.slice(from, index),
      <a key={index} href={found} title={found} target="_blank" rel="noreferrer">
        {host.replace(/^www\./, '') + (isShort ? '' : '/…')}
      </a>,
    );
    from = index + found.length;
  }
  return (
    <>
      {parts}
      {children.slice(from)}
    </>
  );
}

/** Says what belongs here and offers the one thing to do next. */
export function Empty({
  title,
  body,
  action,
  onAction,
}: {
  title: string;
  /** Left out where the reader can only look. */
  body?: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <div className="a-empty">
      <h2 className="t-heading">{title}</h2>
      {body && <p>{body}</p>}
      {action && onAction && (
        <Button variant="primary" onClick={onAction}>
          {action}
        </Button>
      )}
    </div>
  );
}

/** Quiet while all is well. Says so when changes are waiting or the records are samples. */
export function SyncNote() {
  const t = useTranslations('sync');
  const { sync } = useSnapshot();
  if (sync === 'synced' || sync === 'syncing') return null;
  return (
    <p className="a-sync-note" role="status">
      {t(sync)}
    </p>
  );
}

/** The iPhone has the same ones, in the same order, in `Faces.swift`. */
const animals = ['🦊', '🐳', '🐨', '🐥', '🐼', '🦉', '🐢', '🐰'];
/** What an app writes for the person who uses it. The name stays when the language changes. */
const own = ['Me', '我', '自分', '나', 'Moi', 'Ich', 'Yo'];

/** Whether a name only means the person who uses the app. To anybody else it says nothing. */
export const isOwnWord = (name: string) => own.includes(name);

/** Someone in a list of people. */
export interface Someone {
  name: string;
  /** The face they chose. */
  emoji?: string | undefined;
  /** Their own photo: a file of this zone. */
  zoneId?: string | undefined;
  assetId?: string | undefined;
  /** Whether this is the person who uses the app. Without it, the name tells. */
  own?: boolean | undefined;
}

/**
 * How a person looks: the photo or the face chosen for them. Without one, the person who is signed in
 * looks as in the corner of the app, and the others are an animal each.
 */
export function useFace({ name, emoji, zoneId, assetId, own: isMe }: Someone, index = 0) {
  const look = useOwnLook();
  const photo = useFile(zoneId, assetId);
  const isOwn = isMe ?? (isOwnWord(name) || (!!look.name && look.name === name));
  const others = animals.filter((animal) => animal !== look.face);
  return {
    photo: photo ?? (isOwn && !emoji && !assetId ? look.photo : undefined),
    face: emoji ?? (isOwn ? look.face : others[index % others.length]),
  };
}

/** One person. The tint tells people apart as well. */
export function Face({
  index = 0,
  isNew,
  ...someone
}: Someone & {
  index?: number;
  /** Just joined the row, so it makes room for itself. */
  isNew?: boolean;
}) {
  const { photo, face } = useFace(someone, index);
  return (
    <span className="a-face" data-tint={index % 5} data-new={isNew || undefined} aria-hidden="true">
      {photo ? <img src={photo} alt="" /> : <span>{face}</span>}
    </span>
  );
}

/** The people of something, overlapping in one row. The label says it to a screen reader. */
export function Faces({
  people,
  label,
  most = 4,
}: {
  people: readonly Someone[];
  label: string;
  /** How many fit. The last one then counts the rest. */
  most?: number;
}) {
  const shown = people.length > most ? people.slice(0, most - 1) : people;
  const [atFirst] = useState(shown.length);
  return (
    <span className="a-faces" role="img" aria-label={label}>
      {shown.map((person, index) => (
        <Face key={index} {...person} index={index} isNew={index >= atFirst} />
      ))}
      {people.length > shown.length && (
        <span className="a-face" data-more>
          +{people.length - shown.length}
        </span>
      )}
    </span>
  );
}
