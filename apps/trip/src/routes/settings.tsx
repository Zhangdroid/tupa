import { createFileRoute } from '@tanstack/react-router';
import { AccessSection, AccountSection } from '@tupa/account/react';
import { Button } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import {
  AppearanceRow,
  LanguageRow,
  SettingsPage,
  SettingsRow,
  SettingsSection,
  SyncRow,
} from '@tupa/app-web/settings';
import { useSession } from '../app/session';

export const Route = createFileRoute('/settings')({ component: Settings });

function Settings() {
  const t = useTranslations();
  const { demo, setDemo } = useSession();
  return (
    <div className="page arrive">
      <SettingsPage>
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
      </SettingsPage>
    </div>
  );
}
