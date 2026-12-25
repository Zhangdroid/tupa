import { useNavigate } from '@tanstack/react-router';
import { useTranslations } from '@tupa/app-web/i18n';
import { SceneSlot } from '@tupa/app-web/scene';
import { Button } from '@tupa/controls';

/** A trip that is not on this device yet. A slow server may need a while, so there is a way out. */
export function Opening() {
  const t = useTranslations('trip');
  const navigate = useNavigate();
  return (
    <div className="lost" data-page aria-busy="true">
      <SceneSlot scene="arch" className="lost-scene" />
      <h1 className="t-title">{t('opening')}</h1>
      <p>{t('openingBody')}</p>
      <Button className="later" onClick={() => void navigate({ to: '/', replace: true })}>
        {t('back')}
      </Button>
    </div>
  );
}
