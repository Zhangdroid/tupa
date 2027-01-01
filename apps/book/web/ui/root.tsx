import { useMatch } from '@tanstack/react-router';
import { AppFrame, appMessages, useDockLabels } from '@tupa/app-web/app';
import { Welcome } from '@tupa/app-web/front';
import { useTranslations } from '@tupa/app-web/i18n';
import { Dock } from '@tupa/controls';
import type { ReactNode } from 'react';
import { app } from '../core/app';
import { LibraryProvider } from './library';
import { DropBooks, useFilePick } from './shelve';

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
      background={<DropBooks />}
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

/** The plus asks for the file of a book. In a book it is out of the way. */
function AppDock() {
  const t = useTranslations('nav');
  const labels = useDockLabels();
  const reading = useMatch({ from: '/$bookId_/read', shouldThrow: false });
  const { pick, input } = useFilePick();
  if (reading) return null;
  return (
    <>
      {input}
      <Dock
        labels={{ ...labels, add: t('add') }}
        add={{
          title: t('add'),
          items: [{ id: 'file', label: t('add'), icon: 'books' }],
          onSelect: pick,
        }}
      />
    </>
  );
}
