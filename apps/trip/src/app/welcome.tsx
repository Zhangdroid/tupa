import { SignInScreen } from '@tupa/account/react';
import { Button } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import type { SceneName } from '@tupa/scenes';
import { useState } from 'react';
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
      <div className="signing-in">
        <SignInScreen
          app="Trip"
          artwork={<SceneSlot scene="tower" className="signing-in-scene" />}
        />
        <Button variant="ghost" className="signing-in-back" onClick={() => setSigningIn(false)}>
          {tSession('back')}
        </Button>
      </div>
    );
  return (
    <div className="welcome">
      <SceneSlot scene={scenes[index]!} className="welcome-scene" {...swipe} />
      <div className="welcome-text">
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
  );
}
