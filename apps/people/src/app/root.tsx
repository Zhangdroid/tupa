import { useParams } from '@tanstack/react-router';
import { AppFrame, appMessages, useDockLabels } from '@tupa/app-web/app';
import { useSheets } from '@tupa/app-web/form';
import { Welcome } from '@tupa/app-web/front';
import { useTranslations } from '@tupa/app-web/i18n';
import { Dock, type AddItem } from '@tupa/controls';
import type { ReactNode } from 'react';
import { app } from '../core/app';
import type { LineKind } from '../core/model';
import { LibraryProvider, useLibrary } from './library';
import { useLineForm } from './lines';
import { PersonForm } from './person-form';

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
  const t = useTranslations();
  const labels = useDockLabels();
  const show = useSheets();
  const { library } = useLibrary();
  const { add } = useLineForm();
  const { personId } = useParams({ strict: false });
  const person = personId ? library.byId.get(personId) : undefined;
  const lines = [
    { id: 'know', label: t('line.new.know'), icon: 'idea' },
    ...(person?.remembered ? [] : [{ id: 'gift', label: t('line.new.gift'), icon: 'gift' }]),
    { id: 'day', label: t('line.new.day'), icon: 'calendar' },
  ] as AddItem[];
  return (
    <Dock
      labels={labels}
      add={{
        title: person?.name ?? t('nav.add'),
        // On the page of someone everything is about them. Elsewhere there is one thing to add.
        items: person ? lines : [{ id: 'person', label: t('form.new'), icon: 'person-add' }],
        onSelect: (id) => {
          if (id === 'person') show((sheet) => <PersonForm {...sheet} />);
          else add(id as LineKind, person!);
        },
      }}
    />
  );
}
