import { isDemo } from '@tupa/account/demo';
import { Button } from '@tupa/controls';
import { useState } from 'react';
import { useTranslations } from '../i18n';
import { useSnapshot } from '../records';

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

/** Says what belongs here and offers the one thing to do next. */
export function Empty({
  title,
  body,
  action,
  onAction,
}: {
  title: string;
  body: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <div className="a-empty">
      <h2 className="t-heading">{title}</h2>
      <p>{body}</p>
      {action && onAction && <Button onClick={onAction}>{action}</Button>}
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
      {t(isDemo ? 'demoSite' : sync)}
    </p>
  );
}

/** One person, by the first letter of their name. The tint tells people apart. */
export function Face({ name, index = 0 }: { name: string; index?: number }) {
  return (
    <span className="a-face" data-tint={index % 5} aria-hidden="true">
      {Array.from(name.trim())[0]?.toLocaleUpperCase() ?? '?'}
    </span>
  );
}

/** The people of something, overlapping in one row. The label says it to a screen reader. */
export function Faces({ names, label }: { names: readonly string[]; label: string }) {
  const shown = names.length > 4 ? names.slice(0, 3) : names;
  return (
    <span className="a-faces" role="img" aria-label={label}>
      {shown.map((name, index) => (
        <Face key={index} name={name} index={index} />
      ))}
      {names.length > shown.length && (
        <span className="a-face">+{names.length - shown.length}</span>
      )}
    </span>
  );
}
