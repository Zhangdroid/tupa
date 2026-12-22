import { AccessSection, AccountSection, useAccount } from '@tupa/account/react';
import { Button, Card, Menu, Segmented, setScheme, Sheet, type Scheme } from '@tupa/controls';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { languageNames, languages, useLanguageChoice, type Language } from '../i18n';
import { Face } from '../parts';
import { useRecords, useSnapshot } from '../records';
import { useSession } from '../session';

/** The person, at the top right of the first screen of every app. It opens the settings. */
export function Avatar({ onClick }: { onClick: () => void }) {
  const t = useTranslations('settings');
  const { state } = useAccount();
  const user = state.status === 'signed-in' ? state.user : undefined;
  return (
    <button type="button" className="a-avatar" aria-label={t('title')} onClick={onClick}>
      <Face name={user?.name || user?.email || t('me')} />
    </button>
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
  children?: ReactNode;
}) {
  const t = useTranslations('settings');
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={t('title')}>
      <Settings>{children}</Settings>
    </Sheet>
  );
}

/** What every app has settings for: account, language, colors and sync. Children come first. */
function Settings({ children }: { children?: ReactNode }) {
  const t = useTranslations();
  const { demo, setDemo } = useSession();
  return (
    <div className="a-settings">
      {children}
      {demo ? (
        <SettingsSection>
          <SettingsRow label={t('session.demo')} detail={t('session.demoBody')}>
            <Button variant="primary" onClick={() => setDemo(false)}>
              {t('session.leaveDemo')}
            </Button>
          </SettingsRow>
        </SettingsSection>
      ) : (
        <>
          <AccountSection />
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
