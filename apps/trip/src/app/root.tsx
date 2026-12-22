import { Stage } from '@tupa/controls';
import { LanguageProvider, useTranslations, type MessageLoaders } from '@tupa/app-web/i18n';
import { useSnapshot } from '@tupa/app-web/records';
import { useAppearance } from '@tupa/app-web/settings';
import type { ReactNode } from 'react';
import { FormsProvider } from '../forms/sheets';
import { AppDock } from './dock';
import { Empty } from './empty';
import { SceneCanvas, SceneProvider } from './scene-layer';
import { SessionProvider, useSession } from './session';
import { Welcome } from './welcome';

type Module = Promise<{ default: Record<string, unknown> }>;
const both = async (shared: Module, own: Module) => ({
  ...(await shared).default,
  ...(await own).default,
});
const messages: MessageLoaders = {
  'zh-Hans': () =>
    both(import('@tupa/app-web/messages/zh-Hans'), import('../../messages/zh-Hans.json')),
  en: () => both(import('@tupa/app-web/messages/en'), import('../../messages/en.json')),
};

export function App({ children }: { children: ReactNode }) {
  useAppearance();
  return (
    <LanguageProvider loaders={messages}>
      <SessionProvider>
        <SceneProvider>
          <FormsProvider>
            <Frame>{children}</Frame>
          </FormsProvider>
        </SceneProvider>
      </SessionProvider>
    </LanguageProvider>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const { phase } = useSession();
  return (
    <Stage dock={phase === 'open' && <AppDock />}>
      <SceneCanvas />
      {phase === 'welcome' && <Welcome />}
      {phase === 'open' && <WhenReady>{children}</WhenReady>}
    </Stage>
  );
}

/** Screens show only once the first read has finished, so an empty list is never a false one. */
function WhenReady({ children }: { children: ReactNode }) {
  const { ready, failed } = useSnapshot();
  const t = useTranslations('session');
  if (failed)
    return (
      <Empty
        title={t('storage')}
        body={t('storageBody')}
        action={t('reload')}
        onAction={() => location.reload()}
      />
    );
  return ready ? children : null;
}
