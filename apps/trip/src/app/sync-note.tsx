import { useTranslations } from '@tupa/app-web/i18n';
import { useSnapshot } from '@tupa/app-web/records';

/** Quiet while all is well. Says so when changes are waiting or the records are samples. */
export function SyncNote() {
  const t = useTranslations('sync');
  const { sync } = useSnapshot();
  if (sync === 'synced' || sync === 'syncing') return null;
  return (
    <p className="sync-note" role="status">
      {t(sync)}
    </p>
  );
}
