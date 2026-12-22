import { AppFrame, appMessages, useDockLabels } from '@tupa/app-web/app';
import { useSheets } from '@tupa/app-web/form';
import { Welcome } from '@tupa/app-web/front';
import { useTranslations } from '@tupa/app-web/i18n';
import type { AppInfo } from '@tupa/app-web/session';
import { Dock } from '@tupa/controls';
import { palettes } from '@tupa/scenes';
import type { ReactNode } from 'react';
import { directory, types } from '../core/model';
import { addSamples, hasSamples, removeSamples } from '../core/samples';
import { ItemForm } from './item-form';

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

const app: AppInfo = {
  name: 'Sample',
  names: { 'zh-Hans': '示例' },
  path: 'sample',
  directory,
  types,
  addSamples,
  hasSamples,
  removeSamples,
};

export function App({ children }: { children: ReactNode }) {
  return (
    <AppFrame
      app={app}
      messages={messages}
      palette={palettes.forest}
      welcome={<Intro />}
      dock={<AppDock />}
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
  return (
    <Dock
      labels={labels}
      add={{
        title: t('add'),
        // One thing to add opens at once. With more, the button shows them as a list.
        items: [{ id: 'item', label: t('item'), icon: 'edit' }],
        onSelect: () => show((sheet) => <ItemForm {...sheet} />),
      }}
    />
  );
}
