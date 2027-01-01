import { useMatch } from '@tanstack/react-router';
import { AppFrame, appMessages, useDockLabels } from '@tupa/app-web/app';
import { useSheets } from '@tupa/app-web/form';
import { Welcome } from '@tupa/app-web/front';
import { useTranslations } from '@tupa/app-web/i18n';
import { Dock } from '@tupa/controls';
import type { ReactNode } from 'react';
import { app } from '../core/app';
import { KeepSheet } from './keep-sheet';
import { LibraryProvider } from './library';
import { Catcher, Gatherer } from './worker';

const messages = appMessages({
  en: () => import('../../shared/messages/en.json'),
  'zh-Hans': () => import('../../shared/messages/zh-Hans.json'),
  'zh-Hant': () => import('../../shared/messages/zh-Hant.json'),
  ja: () => import('../../shared/messages/ja.json'),
  ko: () => import('../../shared/messages/ko.json'),
  fr: () => import('../../shared/messages/fr.json'),
  de: () => import('../../shared/messages/de.json'),
  es: () => import('../../shared/messages/es.json'),
});

export function App({ children }: { children: ReactNode }) {
  return (
    <AppFrame
      app={app}
      messages={messages}
      welcome={<Intro />}
      dock={<AppDock />}
      background={
        <>
          <Gatherer />
          <Catcher />
        </>
      }
      around={(screens) => <LibraryProvider>{screens}</LibraryProvider>}
    >
      {children}
    </AppFrame>
  );
}

function Intro() {
  const t = useTranslations('intro');
  return (
    <Welcome
      signInScene="tower"
      pages={[
        { scene: 'arch', title: t('one.title'), body: t('one.body') },
        { scene: 'coast', title: t('two.title'), body: t('two.body') },
      ]}
    />
  );
}

function AppDock() {
  const t = useTranslations('nav');
  const labels = useDockLabels();
  const show = useSheets();
  const isReading = useMatch({ from: '/$pageId', shouldThrow: false });
  const isSaving = useMatch({ from: '/save', shouldThrow: false });
  // It still shows messages there.
  if (isReading || isSaving) return <Dock labels={labels} />;
  return (
    <Dock
      labels={labels}
      add={{
        title: t('add'),
        items: [{ id: 'page', label: t('add'), icon: 'arch' }],
        onSelect: () => show((sheet) => <KeepSheet {...sheet} />),
      }}
    />
  );
}
