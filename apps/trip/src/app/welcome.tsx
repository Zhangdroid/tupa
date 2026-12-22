import { PageFooter, SignInScreen } from '@tupa/account/react';
import { Button } from '@tupa/controls';
import { useLanguageChoice, useLocale, useTranslations, type Language } from '@tupa/app-web/i18n';
import type { SceneName } from '@tupa/scenes';
import { useState, type ReactNode } from 'react';
import { SceneSlot, useSceneSwipe } from './scene-layer';
import { useSession } from './session';

const pages = ['one', 'two', 'three'] as const;
const scenes: SceneName[] = ['arch', 'bridge', 'mountain'];

/** Three pages with one picture that changes shape between them. */
export function Welcome() {
  const t = useTranslations('intro');
  const tSession = useTranslations('session');
  const { setDemo } = useSession();
  const [index, setIndex] = useState(0);
  const [signingIn, setSigningIn] = useState(false);
  const swipe = useSceneSwipe(scenes, index, setIndex);
  const last = index === pages.length - 1;
  const page = pages[index]!;
  if (signingIn)
    return (
      <Frame
        action={
          <Button variant="ghost" onClick={() => setSigningIn(false)}>
            {tSession('back')}
          </Button>
        }
      >
        <div className="signing-in">
          <SceneSlot scene="tower" className="signing-in-scene" />
          <SignInScreen app="Trip" />
        </div>
      </Frame>
    );
  return (
    <Frame>
      <div className="welcome">
        <SceneSlot scene={scenes[index]!} className="welcome-scene" {...swipe} />
        <div className="welcome-text" data-quiet>
          <div key={page} className="arrive">
            <h1>{t(`${page}.title`)}</h1>
            <p>{t(`${page}.body`)}</p>
          </div>
          <div className="dots" aria-hidden="true">
            {pages.map((name) => (
              <i key={name} data-on={name === page || undefined} />
            ))}
          </div>
          <div className="welcome-actions">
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

/** The name of the app above, and which server this is below. */
function Frame({ action, children }: { action?: ReactNode; children: ReactNode }) {
  const { choose } = useLanguageChoice();
  return (
    <div className="front">
      <header className="ta-brand">
        <a href={import.meta.env.BASE_URL}>
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width="40" height="40" />
          <span>Trip</span>
        </a>
        {action}
      </header>
      {children}
      <PageFooter language={useLocale() as Language} onLanguageChange={choose} online />
    </div>
  );
}
