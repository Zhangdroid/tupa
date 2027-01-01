import {
  AccountAvatar,
  AccountDetails,
  AccountSection,
  PreferencesSection,
  ServerSection,
  SettingLine,
} from '@tupa/account/react';
import { AssistantButton, AssistantSection } from '@tupa/assistant';
import { AsyncButton, Button, Card, type IconName, Sheet, toast } from '@tupa/controls';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import { useTranslations } from 'use-intl';
import { useSheets, type OpenSheet } from '../forms';
import { useLocale } from '../../core/i18n';
import { useRecords, useSnapshot } from '../../core/records';
import { useSession } from '../session';
import { useSandbox } from './sandbox';

/** The avatar and a direct link should open the same sheet, including the app's extra rows. */
export function useOpenSettings(Panel: ComponentType<OpenSheet> = SettingsSheet) {
  const show = useSheets();
  return useCallback(() => show((sheet) => <Panel {...sheet} />), [Panel, show]);
}

/** Open a settings link once and leave the app home underneath the sheet. */
export function SettingsLink({
  navigate,
  panel,
}: {
  navigate: (options: { to: '/'; replace: true }) => unknown;
  panel?: ComponentType<OpenSheet>;
}) {
  const open = useOpenSettings(panel);
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    open();
    void navigate({ to: '/', replace: true });
  }, [navigate, open]);
  return null;
}

/** The person, at the top right of the first screen of every app. It opens the settings. */
export function Avatar({ onClick }: { onClick: () => void }) {
  const t = useTranslations('settings');
  return (
    <div className="a-corner">
      <AssistantButton />
      <AccountAvatar name={t('me')} label={t('title')} onClick={onClick} />
    </div>
  );
}

/** Settings open over the screen a person is on, so there is nothing to find the way back from. */
export function SettingsSheet({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** What this app adds below. */
  children?: ReactNode;
}) {
  const t = useTranslations('settings');
  // After signing out or leaving the samples, the first pages are what matters.
  const { phase } = useSession();
  const isOver = open && phase === 'welcome';
  useEffect(() => {
    if (isOver) onClose();
  }, [isOver, onClose]);
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={t('title')}>
      <Settings>{children}</Settings>
    </Sheet>
  );
}

/** What every app has settings for: the person, their preferences, sync and signing in. */
function Settings({ children }: { children?: ReactNode }) {
  const t = useTranslations();
  const { demo, setDemo } = useSession();
  return (
    <div className="a-settings">
      {demo ? (
        <SettingsSection>
          <SettingsRow label={t('session.demo')} detail={t('session.demoBody')}>
            <Button variant="primary" onClick={() => setDemo(false)}>
              {t('session.leaveDemo')}
            </Button>
          </SettingsRow>
        </SettingsSection>
      ) : (
        <AccountSection />
      )}
      <PreferencesSection />
      {!demo && (
        <>
          <AssistantSection />
          <Server />
          <AccountDetails />
          <Examples />
        </>
      )}
      {children}
    </div>
  );
}

/** On a test server only: records to look at, and a way to be rid of them. */
function Examples() {
  const t = useTranslations('examples');
  const isSandbox = useSandbox();
  const locale = useLocale();
  const { app } = useSession();
  const store = useRecords();
  useSnapshot();
  // The records change while the work goes on. The button keeps saying what it does.
  const [adding, setAdding] = useState<boolean>();
  if (!isSandbox) return null;
  const has = adding === undefined ? app.hasSamples(store) : !adding;
  return (
    <SettingsSection title={t('title')}>
      <SettingsRow label={t('label')} detail={t(has ? 'removeBody' : 'addBody')}>
        <AsyncButton
          action={async () => {
            setAdding(!has);
            try {
              await (has ? app.removeSamples(store) : app.addSamples(store, locale));
              toast(t(has ? 'removed' : 'added'));
            } finally {
              setAdding(undefined);
            }
          }}
          busy={t(has ? 'removing' : 'adding')}
          done={t(has ? 'added' : 'removed')}
        >
          {t(has ? 'remove' : 'add')}
        </AsyncButton>
      </SettingsRow>
    </SettingsSection>
  );
}

export function SettingsSection({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="a-section">
      <Card>
        {title && <h2 className="t-heading">{title}</h2>}
        {children}
      </Card>
    </section>
  );
}

/** A setting: its name, an optional explanation, and the control that changes it. */
export function SettingsRow(row: {
  label: ReactNode;
  detail?: ReactNode;
  icon?: IconName;
  /** The light in the icon is on while this is in use. */
  lit?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="a-setting">
      <SettingLine {...row} />
    </div>
  );
}

function Server() {
  const { sync, pending } = useSnapshot();
  return (
    <ServerSection lit={sync === 'synced' && pending === 0}>
      <SyncRow />
    </ServerSection>
  );
}

function SyncRow() {
  const t = useTranslations('sync');
  const store = useRecords();
  const locale = useLocale();
  const { sync, pending, blockedBy, lastSync } = useSnapshot();
  return (
    <SettingsRow
      lit={sync === 'synced' && pending === 0}
      label={t(blockedBy ?? sync)}
      // While it sends, a count would come and go in a moment and push the button about.
      detail={
        pending > 0 &&
        sync !== 'syncing' && (
          <>
            {t('pending', { count: pending })}
            {lastSync && (
              <>
                <br />
                {t('last', { when: new Date(lastSync).toLocaleString(locale) })}
              </>
            )}
          </>
        )
      }
    >
      {sync !== 'demo' && (
        <AsyncButton
          action={async () => {
            await store.sync();
            // The line beside it says what went wrong.
            if (store.getSnapshot().sync !== 'synced') throw Error('not_synced');
          }}
          busy={t('syncing')}
          done={t('synced')}
        >
          {t('now')}
        </AsyncButton>
      )}
    </SettingsRow>
  );
}
