import { AppFrame, appMessages } from '@tupa/app-web/app';
import { Welcome } from '@tupa/app-web/front';
import { useTranslations } from '@tupa/app-web/i18n';
import type { AppInfo } from '@tupa/app-web/session';
import { palettes } from '@tupa/scenes';
import type { ReactNode } from 'react';
import { addSamples, hasSamples, removeSamples } from '../core/samples';
import { FormsProvider } from '../forms/sheets';
import { AppDock } from './dock';
import { Dress } from './dress';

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
  name: 'Trip',
  path: 'trip',
  directory: 'tupa.trip',
  addSamples,
  hasSamples,
  removeSamples,
};

export function App({ children }: { children: ReactNode }) {
  return (
    <AppFrame
      app={app}
      messages={messages}
      palette={palettes.dusk}
      welcome={<Intro />}
      dock={<AppDock />}
      wrap={(screens) => <FormsProvider>{screens}</FormsProvider>}
      background={<Dress />}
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
        { scene: 'bridge', title: t('two.title'), body: t('two.body') },
        { scene: 'mountain', title: t('three.title'), body: t('three.body') },
      ]}
    />
  );
}
