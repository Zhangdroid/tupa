import { useMatch } from '@tanstack/react-router';
import { AppFrame, appMessages, useDockLabels } from '@tupa/app-web/app';
import { Welcome } from '@tupa/app-web/front';
import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { useUploads } from '@tupa/app-web/uploads';
import { Dock, toast } from '@tupa/controls';
import { useEffect, type ReactNode } from 'react';
import { app } from '../core/app';
import { useAddPhotos } from './add';
import { ChoosingProvider, useChoosing } from './choosing';
import { LibraryProvider } from './library';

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
          <ChoosingProvider>{screens}</ChoosingProvider>
        </LibraryProvider>
      )}
      background={<News />}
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

/** What was sent lies on the server first, and this device fetches it from there. */
function News() {
  const store = useRecords();
  const { changes } = useUploads().uploads;
  useEffect(() => {
    if (changes) void store.sync().catch(() => {});
  }, [store, changes]);
  return null;
}

/**
 * The plus. Beside a single photo, in an album and while someone chooses it is gone, but its place
 * still brings back what was deleted.
 */
function AppDock() {
  const t = useTranslations();
  const labels = useDockLabels();
  const add = useAddPhotos();
  const isOpen = useMatch({ from: '/_wall/$photoId', shouldThrow: false });
  const wall = useMatch({ from: '/_wall', shouldThrow: false });
  const { chosen } = useChoosing();
  return (
    <Dock
      labels={labels}
      {...(isOpen || chosen || wall?.search.album
        ? {}
        : {
            add: {
              title: t('nav.add'),
              items: [{ id: 'photos', label: t('nav.add'), icon: 'photo' as const }],
              onSelect: () => add.pick(() => toast(t('common.saveFailed'))),
            },
          })}
    />
  );
}
