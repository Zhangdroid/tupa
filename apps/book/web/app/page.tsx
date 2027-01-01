import { useNavigate, useRouter } from '@tanstack/react-router';
import { PageFooter } from '@tupa/account/react';
import { backToApp, stepBack } from '@tupa/app-web/app/back';
import { useLocale, useTranslations, type Language } from '@tupa/app-web/i18n';
import { SyncNote } from '@tupa/app-web/parts';
import { Icon, type IconName } from '@tupa/controls';
import type { ReactNode } from 'react';

/** Leads back to where someone came from: the first screen, or the list as they had filtered it. */
export function useBack() {
  const router = useRouter();
  const navigate = useNavigate();
  return () => {
    const isAbove = (href: string) =>
      new URL(href, location.origin).pathname.replace(/\/$/, '') === '';
    if (!stepBack(router, isAbove)) void navigate({ to: '/' });
  };
}

/** Without glass, because the bar stays while the page scrolls below it. */
export const BarButton = ({
  icon,
  label,
  onClick,
  pressed,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  pressed?: boolean;
}) => (
  <button type="button" aria-label={label} aria-pressed={pressed} onClick={onClick}>
    <Icon name={icon} />
  </button>
);

/** A page below the first screen. `actions` stand at the top right. */
export function InnerPage({ actions, children }: { actions?: ReactNode; children: ReactNode }) {
  const t = useTranslations('common');
  const language = useLocale() as Language;
  const router = useRouter();
  const back = useBack();
  return (
    <div className="a-home bk-page">
      <header className="bk-bar">
        <BarButton icon="left" label={t('back')} onClick={() => backToApp(router) || back()} />
        <i />
        {actions}
      </header>
      <div className="a-main" data-page>
        {children}
        <SyncNote />
      </div>
      <PageFooter language={language} />
    </div>
  );
}
