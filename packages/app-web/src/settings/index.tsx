import { forgetDemo, isDemo } from '@tupa/account/demo';
import { AccessSection, AccountSection, useAccount } from '@tupa/account/react';
import { AssistantButton, AssistantSection } from '@tupa/assistant';
import {
  AsyncButton,
  AvatarButton,
  Button,
  Card,
  HoldButton,
  Menu,
  Segmented,
  setScheme,
  Sheet,
  toast,
  type Scheme,
} from '@tupa/controls';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { languageNames, languages, useLanguageChoice, useLocale, type Language } from '../i18n';
import { useRecords, useSnapshot } from '../records';
import { useSession } from '../session';
import { useSandbox } from './sandbox';

/** The person, at the top right of the first screen of every app. It opens the settings. */
export function Avatar({ onClick }: { onClick: () => void }) {
  const t = useTranslations('settings');
  const { state } = useAccount();
  const user = state.status === 'signed-in' ? state.user : undefined;
  return (
    <div className="a-corner">
      <AssistantButton />
      <AvatarButton name={user?.name || t('me')} label={t('title')} onClick={onClick} />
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
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={t('title')}>
      <Settings />
      {children}
    </Sheet>
  );
}

/** What every app has settings for: account, language, colors and sync. */
function Settings() {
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
        <>
          <Examples />
          <AccountSection />
          <AssistantSection />
          <AccessSection />
        </>
      )}
      <SettingsSection title={t('settings.general')}>
        <LanguageRow />
        <AppearanceRow />
      </SettingsSection>
      {!demo && (
        <SettingsSection title={t('settings.sync')}>
          <SyncRow />
        </SettingsSection>
      )}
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
      {title && <h2>{title}</h2>}
      <Card>{children}</Card>
    </section>
  );
}

/** A setting: its name, an optional explanation, and the control that changes it. */
export function SettingsRow({
  label,
  detail,
  children,
}: {
  label: ReactNode;
  detail?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="t-row a-setting">
      <span>
        {label}
        {detail && <small>{detail}</small>}
      </span>
      {children}
    </div>
  );
}

const SCHEME_KEY = 'tupa.appearance';
const schemes = ['system', 'light', 'dark'] as const;
const savedScheme = (): Scheme => {
  try {
    return schemes.find((scheme) => scheme === localStorage.getItem(SCHEME_KEY)) ?? 'system';
  } catch {
    return 'system';
  }
};

/** Applies the chosen appearance. Call it once near the root. Every app on the server follows it. */
export function useAppearance() {
  useEffect(() => {
    const apply = () => setScheme(savedScheme());
    apply();
    addEventListener('storage', apply);
    return () => removeEventListener('storage', apply);
  }, []);
}

function AppearanceRow() {
  const t = useTranslations('settings');
  const [scheme, choose] = useState(savedScheme);
  return (
    <SettingsRow label={t('appearance')}>
      <Segmented
        aria-label={t('appearance')}
        value={scheme}
        onValueChange={(next) => {
          choose(next);
          setScheme(next);
          try {
            localStorage.setItem(SCHEME_KEY, next);
          } catch {
            // Private browsing can refuse storage. The choice applies until the page closes.
          }
        }}
        items={schemes.map((value) => ({ value, label: t(value) }))}
      />
    </SettingsRow>
  );
}

function LanguageRow() {
  const t = useTranslations('settings');
  const { choice, choose } = useLanguageChoice();
  return (
    <SettingsRow label={t('language')}>
      <Menu<Language | 'system'>
        aria-label={t('language')}
        value={choice ?? 'system'}
        onValueChange={(next) => choose(next === 'system' ? undefined : next)}
        items={[
          { value: 'system', label: t('system') },
          ...languages.map((value) => ({ value, label: languageNames[value] })),
        ]}
      />
    </SettingsRow>
  );
}

function SyncRow() {
  const t = useTranslations('sync');
  const store = useRecords();
  const { sync, pending } = useSnapshot();
  return (
    <SettingsRow label={t(sync)} detail={pending > 0 && t('pending', { count: pending })}>
      {sync !== 'demo' && (
        <Button disabled={sync === 'syncing'} onClick={() => void store.sync()}>
          {t('now')}
        </Button>
      )}
    </SettingsRow>
  );
}
