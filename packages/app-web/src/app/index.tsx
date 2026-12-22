import { useSavedScheme } from '@tupa/account/react';
import { PageSwitch, Stage } from '@tupa/controls';
import type { PalettePair } from '@tupa/scenes';
import type { ReactNode } from 'react';
import { SheetsProvider } from '../form';
import { LanguageProvider, type MessageLoaders, useTranslations } from '../i18n';
import { Empty } from '../parts';
import { PhotoProvider, usePhotoStage } from '../photo';
import { useSnapshot } from '../records';
import { SceneCanvas, SceneProvider } from '../scene';
import { type AppInfo, SessionProvider, useSession } from '../session';

type Module = Promise<{ default: Record<string, unknown> }>;
/** Texts of the app, one loader for each language. The shared texts come along by themselves. */
export type AppMessages = Record<keyof MessageLoaders, () => Module>;

const both = async (shared: Module, own: Module) => ({
  ...(await shared).default,
  ...(await own).default,
});
/** Call it once, outside of components. */
export const appMessages = (own: AppMessages): MessageLoaders => ({
  en: () => both(import('@tupa/messages/en'), own.en()),
  'zh-Hans': () => both(import('@tupa/messages/zh-Hans'), own['zh-Hans']()),
});

export interface AppFrameProps {
  app: AppInfo;
  /** From `appMessages`. */
  messages: MessageLoaders;
  /** The colors of the grain pictures. */
  palette: PalettePair;
  /** What shows before someone signs in: `Welcome` with the pages of this app. */
  welcome: ReactNode;
  /** The add button. It shows once the records are open. */
  dock: ReactNode;
  /** Providers of the app that need records, around every screen. */
  wrap?: (screens: ReactNode) => ReactNode;
  /** Work without a screen, while the records are open. */
  background?: ReactNode;
  children: ReactNode;
}

/**
 * Everything around the screens of an app: language, sign-in, records, picture, photo and sheets.
 * It shows the first pages, waits for the records and says when this browser cannot keep any.
 */
export function AppFrame({ app, messages, wrap = (screens) => screens, ...rest }: AppFrameProps) {
  useSavedScheme();
  return (
    <LanguageProvider loaders={messages}>
      <SessionProvider app={app}>
        <SceneProvider>
          <PhotoProvider>
            <SheetsProvider>{wrap(<Frame {...rest} />)}</SheetsProvider>
          </PhotoProvider>
        </SceneProvider>
      </SessionProvider>
    </LanguageProvider>
  );
}

function Frame({
  palette,
  welcome,
  dock,
  background,
  children,
}: Omit<AppFrameProps, 'app' | 'messages' | 'wrap'>) {
  const { phase } = useSession();
  const photo = usePhotoStage();
  const { ready, failed } = useSnapshot();
  // Screens show only once the first read has finished, so an empty list is never a false one.
  const page = phase === 'open' ? (failed ? 'failed' : ready ? 'open' : null) : phase;
  return (
    <Stage dock={phase === 'open' && dock} {...photo}>
      <SceneCanvas palette={palette} hidden={Boolean(photo.photo)} />
      <PageSwitch id={page === 'loading' ? null : page}>
        {page === 'welcome' && welcome}
        {page === 'failed' && <Failed />}
        {page === 'open' && children}
      </PageSwitch>
      {page === 'open' && background}
    </Stage>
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

/** What the buttons of `Dock` are called. */
export function useDockLabels() {
  const t = useTranslations();
  return {
    navigation: t('nav.label'),
    add: t('nav.add'),
    close: t('common.close'),
    undo: t('common.undo'),
  };
}
