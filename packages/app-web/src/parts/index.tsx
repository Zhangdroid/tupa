import { Button } from '@tupa/controls';
import { useTranslations } from '../i18n';
import { useSnapshot } from '../records';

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
      {t(sync)}
    </p>
  );
}
