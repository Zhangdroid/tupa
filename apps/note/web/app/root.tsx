import { useMatch, useNavigate } from '@tanstack/react-router';
import { AppFrame, appMessages, useDockLabels } from '@tupa/app-web/app';
import { Welcome } from '@tupa/app-web/front';
import { useTranslations } from '@tupa/app-web/i18n';
import { Dock } from '@tupa/controls';
import type { ReactNode } from 'react';
import { app } from '../core/app';
import { LibraryProvider, useLibrary } from './library';
import { isSheet } from './note';
import { keepTyping } from './typed';
import { useWriting, WritingProvider } from './writing';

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
      around={(screens) => (
        <LibraryProvider>
          <WritingProvider>{screens}</WritingProvider>
        </LibraryProvider>
      )}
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

/** The plus begins a note, and in a note it puts something in. */
function AppDock() {
  const t = useTranslations('nav');
  const labels = useDockLabels();
  const navigate = useNavigate();
  const writing = useWriting();
  const { notes } = useLibrary();
  const match = useMatch({ from: '/$noteId', shouldThrow: false });
  const isOpen = match && isSheet(match.params.noteId, notes);
  return (
    <Dock
      labels={isOpen ? { ...labels, add: t('put') } : labels}
      add={
        isOpen
          ? {
              title: t('put'),
              items: [{ id: 'insert', label: t('put'), icon: 'suitcase' }],
              onSelect: () => writing.current?.insert(),
            }
          : {
              title: t('add'),
              items: [{ id: 'note', label: t('add'), icon: 'edit' }],
              onSelect: () => {
                keepTyping();
                void navigate({ to: '/$noteId', params: { noteId: 'new' } });
              },
            }
      }
    />
  );
}
