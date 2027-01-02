import { useState } from 'react';
import { AsyncButton } from '@tupa/controls';
import { useTranslations } from '../../core/i18n';
import { useRecords, useSnapshot } from '../../core/records';
import { syncDisplay } from '../../core/records/display';

/** The command only starts a pass. The resulting snapshot says whether it worked. */
export function useSyncFeedback() {
  const t = useTranslations('sync');
  const store = useRecords();
  const snapshot = useSnapshot();
  const display = syncDisplay(snapshot);
  const [tried, setTried] = useState(false);
  if (tried && !display.offersRetry) setTried(false);
  const label = t(
    tried && display.offersRetry ? 'stillOffline' : (snapshot.blockedBy ?? snapshot.sync),
  );
  const action = (display.allowsSync || snapshot.sync === 'syncing') && (
    <AsyncButton
      disabled={!display.allowsSync}
      onError={() => setTried(display.offersRetry)}
      action={async () => {
        await store.sync();
        if (store.getSnapshot().sync !== 'synced') throw Error('not_synced');
      }}
      busy={t('syncing')}
      done={t('synced')}
    >
      {t(display.offersRetry ? 'retry' : 'now')}
    </AsyncButton>
  );
  return { display, label, action };
}

/** Background passes stay quiet. A failed pass leaves the content and the action in place. */
export function SyncNote() {
  const { display, label, action } = useSyncFeedback();
  if (!display.showsNotice) return null;
  return (
    <div className="a-sync-note">
      <p role="status">{label}</p>
      {display.offersRetry && action}
    </div>
  );
}
