import { PageFooter, SignInScreen } from '@tupa/account/react';
import { Button, changePage, Headline } from '@tupa/controls';
import { useLocale, useTranslations, type Language } from '../../core/i18n';
import type { SceneName } from '@tupa/scenes';
import { useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { SceneSlot, useSceneSwipe } from '../scene';
import { useAppName, useSession } from '../session';

export interface WelcomePage {
  scene: SceneName;
  title: string;
  body: string;
}

/** What the app is for, then the sign-in. One picture changes shape between the pages. */
export function Welcome({
  pages,
  signInScene,
}: {
  pages: readonly WelcomePage[];
  signInScene: SceneName;
}) {
  const t = useTranslations('front');
  const tSession = useTranslations('session');
  const { setDemo } = useSession();
  const name = useAppName();
  const scenes = pages.map((one) => one.scene);
  const [{ index, before }, setStep] = useState<{ index: number; before?: number }>({ index: 0 });
  const setIndex = (next: number) => setStep({ index: next, before: index });
  const [signingIn, setOwnSigningIn] = useState(false);
  const setSigningIn = (next: boolean) =>
    changePage(() => flushSync(() => setOwnSigningIn(next)), next ? 'forward' : 'back');
  const swipe = useSceneSwipe(scenes, index, setIndex);
  const last = index === pages.length - 1;
  const page = pages[index]!;
  if (signingIn)
    return (
      <Frame
        scene={signInScene}
        action={
          <Button variant="ghost" onClick={() => setSigningIn(false)}>
            {tSession('back')}
          </Button>
        }
      >
        <div className="a-sign-in">
          <SceneSlot scene={signInScene} className="a-sign-in-scene" />
          <SignInScreen app={name} />
        </div>
      </Frame>
    );
  return (
    <Frame scene={page.scene}>
      <div className="a-welcome">
        <SceneSlot scene={page.scene} className="a-welcome-scene" {...swipe} />
        <div className="a-welcome-text" data-quiet data-page>
          <div
            key={index}
            className={before === undefined ? undefined : 'glide'}
            data-back={before !== undefined && before > index ? '' : undefined}
          >
            <Headline as="h1" size="display" of={page.title.split('\n')} />
            <p>{page.body}</p>
          </div>
          <div className="a-dots" aria-hidden="true">
            {pages.map((one) => (
              <i key={one.scene} data-on={one === page || undefined} />
            ))}
          </div>
          <div className="a-welcome-actions">
            <Button
              variant="primary"
              onClick={() => (last ? setSigningIn(true) : setIndex(index + 1))}
            >
              {last ? t('start') : t('next')}
            </Button>
            <Button variant="ghost" onClick={() => setDemo(true)}>
              {t('samples')}
            </Button>
          </div>
        </div>
      </div>
    </Frame>
  );
}

/** Where this app is served. Its icon is in `public/icon.svg`. */
const base = import.meta.env.BASE_URL;

/** The name of the app above, and which server this is below. */
function Frame({
  scene,
  action,
  children,
}: {
  scene: SceneName;
  action?: ReactNode;
  children: ReactNode;
}) {
  const name = useAppName();
  return (
    <div className="a-front" data-door={scene === 'arch' ? '' : undefined}>
      <header className="ta-brand">
        <a href={base}>
          <img src={`${base}icon.svg`} alt="" width="40" height="40" />
          <span>{name}</span>
        </a>
        {action}
      </header>
      {children}
      <PageFooter language={useLocale() as Language} online />
    </div>
  );
}
