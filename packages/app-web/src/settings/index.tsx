import { forgetDemo, isDemo } from '@tupa/account/demo';
import {
  AccountAvatar,
  AccountDetails,
  AccountSection,
  PreferencesSection,
  ServerSection,
  SettingLine,
} from '@tupa/account/react';
import { AssistantButton, AssistantSection } from '@tupa/assistant';
import { AsyncButton, Button, Card, HoldButton, type IconName, Sheet, toast } from '@tupa/controls';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { useLocale } from '../i18n';
import { useRecords, useSnapshot } from '../records';
import { useSession } from '../session';
import { useSandbox } from './sandbox';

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
      {isDemo ? (
        <DemoSite />
      ) : demo ? (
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
          {!isDemo && <AssistantSection />}
          {isDemo ? (
            <SettingsSection>
              <SyncRow icon="server" />
            </SettingsSection>
          ) : (
            <Server />
          )}
          <AccountDetails />
          <Examples />
        </>
      )}
      {children}
    </div>
  );
}

/** On the public demo only: what it is, and a way back to how it was. */
function DemoSite() {
  const t = useTranslations('demoSite');
  return (
    <SettingsSection>
      <SettingsRow label={t('label')} detail={t('body')}>
        <Button variant="primary" onClick={() => location.assign('https://tupa.one')}>
          {t('getOwn')}
        </Button>
      </SettingsRow>
      <SettingsRow label={t('again')} detail={t('againBody')}>
        <HoldButton
          onConfirm={() => {
            forgetDemo();
            location.assign(import.meta.env.BASE_URL);
          }}
        >
          {t('hold')}
        </HoldButton>
      </SettingsRow>
    </SettingsSection>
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

function SyncRow({ icon }: { icon?: IconName }) {
  const t = useTranslations('sync');
  const store = useRecords();
  const { sync, pending } = useSnapshot();
  return (
    <SettingsRow
      {...(icon && { icon })}
      lit={sync === 'synced' && pending === 0}
      label={t(sync)}
      detail={pending > 0 && t('pending', { count: pending })}
    >
      {sync !== 'demo' && (
        <Button disabled={sync === 'syncing'} onClick={() => void store.sync()}>
          {t('now')}
        </Button>
      )}
    </SettingsRow>
  );
}
