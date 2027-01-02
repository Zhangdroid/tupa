import { loadAccountMessages, useSavedScheme } from '@tupa/account/react';
import { PageSwitch, Stage } from '@tupa/controls';
import type { ReactNode } from 'react';
import { SheetsProvider } from '../forms';
import {
  LanguageProvider,
  type Language,
  languages,
  type MessageLoaders,
  useTranslations,
} from '../../core/i18n';
import { Loading, LoadFailure } from '../components/feedback';
import { PhotoProvider, usePhotoStage } from '../photos';
import { useSnapshot } from '../../core/records';
import { SceneCanvas, SceneProvider } from '../scene';
import { type AppInfo, SessionProvider, useSession } from '../session';

type Module = Promise<{ default: Record<string, unknown> }>;
/** Texts of the app, one loader for each language. The shared texts come along by themselves. */
export type AppMessages = Record<Language, () => Module>;

/** What every app says, such as "Save", in each language. */
const shared: AppMessages = {
  en: () => import('@tupa/messages/en'),
  'zh-Hans': () => import('@tupa/messages/zh-Hans'),
  'zh-Hant': () => import('@tupa/messages/zh-Hant'),
  ja: () => import('@tupa/messages/ja'),
  ko: () => import('@tupa/messages/ko'),
  fr: () => import('@tupa/messages/fr'),
  de: () => import('@tupa/messages/de'),
  es: () => import('@tupa/messages/es'),
};
/** Call it once, outside of components. */
export const appMessages = (own: AppMessages): MessageLoaders => {
  const loader = (language: Language) => async () => {
    const [common, texts] = await Promise.all([
      shared[language](),
      own[language](),
      loadAccountMessages(language),
    ]);
    return { ...common.default, ...texts.default };
  };
  return Object.fromEntries(
    languages.map((language) => [language, loader(language)]),
  ) as MessageLoaders;
};

export interface AppFrameProps {
  app: AppInfo;
  /** From `appMessages`. */
  messages: MessageLoaders;
  /** What shows before someone signs in: `Welcome` with the pages of this app. */
  welcome: ReactNode;
  /** The add button. It shows once the records are open. */
  dock: ReactNode;
  /** Providers of the app that need records, around every screen. */
  wrap?: (screens: ReactNode) => ReactNode;
  /** What the sheets need too, such as records the app has read already. */
  around?: (all: ReactNode) => ReactNode;
  /** Work without a screen, while the records are open. */
  background?: ReactNode;
  children: ReactNode;
}

/**
 * Everything around the screens of an app: language, sign-in, records, picture, photo and sheets.
 * It shows the first pages, waits for the records and says when this browser cannot keep any.
 */
const same = (children: ReactNode) => children;

export function AppFrame({ app, messages, wrap = same, around = same, ...rest }: AppFrameProps) {
  useSavedScheme();
  return (
    <LanguageProvider loaders={messages}>
      <SessionProvider app={app}>
        <SceneProvider>
          <PhotoProvider>
            {around(<SheetsProvider>{wrap(<Frame {...rest} />)}</SheetsProvider>)}
          </PhotoProvider>
        </SceneProvider>
      </SessionProvider>
    </LanguageProvider>
  );
}

function Frame({
  welcome,
  dock,
  background,
  children,
}: Omit<AppFrameProps, 'app' | 'messages' | 'wrap' | 'around'>) {
  const { phase } = useSession();
  const photo = usePhotoStage();
  const t = useTranslations('sync');
  const { ready, failed } = useSnapshot();
  // Screens show only once the first read has finished, so an empty list is never a false one.
  const page = phase === 'open' ? (failed ? 'failed' : ready ? 'open' : null) : phase;
  return (
    <Stage dock={page === 'open' && dock} {...photo}>
      <SceneCanvas hidden={Boolean(photo.photo)} />
      <PageSwitch id={page === 'loading' ? null : page}>
        {(page === 'loading' || page === null) && <Loading message={t('loading')} />}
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
    <LoadFailure
      title={t('storage')}
      detail={t('storageBody')}
      action={t('reload')}
      retry={() => location.reload()}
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
