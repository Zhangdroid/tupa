import { PageSwitch, Stage } from '@tupa/controls';
import { LanguageProvider, useTranslations, type MessageLoaders } from '@tupa/app-web/i18n';
import { useSnapshot } from '@tupa/app-web/records';
import { useAppearance } from '@tupa/app-web/settings';
import { palettes } from '@tupa/scenes';
import type { ReactNode } from 'react';
import { addSamples, hasSamples, removeSamples } from '../core/samples';
import { Dress } from './dress';
import { FormsProvider } from '../forms/sheets';
import { AppDock } from './dock';
import { Empty } from '@tupa/app-web/parts';
import { PhotoProvider, usePhotoStage } from '@tupa/app-web/photo';
import { SceneCanvas, SceneProvider } from '@tupa/app-web/scene';
import { type AppInfo, SessionProvider, useSession } from '@tupa/app-web/session';
import { Welcome } from '@tupa/app-web/front';

type Module = Promise<{ default: Record<string, unknown> }>;
const both = async (shared: Module, own: Module) => ({
  ...(await shared).default,
  ...(await own).default,
});
const messages: MessageLoaders = {
  'zh-Hans': () =>
    both(import('@tupa/messages/zh-Hans'), import('../../shared/messages/zh-Hans.json')),
  en: () => both(import('@tupa/messages/en'), import('../../shared/messages/en.json')),
};

const app: AppInfo = {
  name: 'Trip',
  path: 'trip',
  directory: 'tupa.trip',
  addSamples,
  hasSamples,
  removeSamples,
};

export function App({ children }: { children: ReactNode }) {
  useAppearance();
  return (
    <LanguageProvider loaders={messages}>
      <SessionProvider app={app}>
        <SceneProvider>
          <PhotoProvider>
            <FormsProvider>
              <Frame>{children}</Frame>
            </FormsProvider>
          </PhotoProvider>
        </SceneProvider>
      </SessionProvider>
    </LanguageProvider>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const { phase } = useSession();
  const photo = usePhotoStage();
  const { ready, failed } = useSnapshot();
  // Screens show only once the first read has finished, so an empty list is never a false one.
  const page = phase === 'open' ? (failed ? 'failed' : ready ? 'open' : null) : phase;
  return (
    <Stage dock={phase === 'open' && <AppDock />} {...photo}>
      <SceneCanvas palette={palettes.dusk} hidden={Boolean(photo.photo)} />
      <PageSwitch id={page === 'loading' ? null : page}>
        {page === 'welcome' && <Intro />}
        {page === 'failed' && <Failed />}
        {page === 'open' && children}
      </PageSwitch>
      {page === 'open' && <Dress />}
    </Stage>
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

function Failed() {
  const t = useTranslations('session');
  return (
    <Empty
      title={t('storage')}
      body={t('storageBody')}
      action={t('reload')}
      onAction={() => location.reload()}
    />
  );
}
