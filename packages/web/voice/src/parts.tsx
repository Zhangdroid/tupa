import { Button, Icon, Menu } from '@tupa/controls';
import { spoken } from '@tupa/spoken-language';
import { languageName, type Voice } from './use-dictation';

/** Whether words still arrive, and whether the microphone is taken in any way. */
export function voiceIs({ state }: Pick<Voice, 'state'>) {
  // The last words are still on their way while it finishes.
  const listening = ['listening', 'listeningOnline', 'finishing'].includes(state);
  return {
    listening,
    busy: listening || ['asking', 'waiting', 'fetching', 'slow'].includes(state),
  };
}

/** The texts that stand under `voice` in the shared messages. */
export type VoiceText = (
  key: 'listen' | 'stop' | 'switch' | 'switchNote' | 'language' | 'online' | 'onlineNote',
  values?: Record<string, string>,
) => string;

/** Begins to listen, and becomes a square that stops it. */
export const MicButton = ({
  voice,
  t,
  onSpeak,
}: {
  voice: Voice;
  t: VoiceText;
  /** Someone is about to speak. */
  onSpeak?: (() => void) | undefined;
}) => {
  const { busy } = voiceIs(voice);
  return (
    <button
      type="button"
      className="v-mic"
      aria-label={t(busy ? 'stop' : 'listen')}
      data-on={busy ? '' : undefined}
      onClick={() => {
        if (busy) return voice.stop();
        onSpeak?.();
        voice.start();
      }}
    >
      <Icon name="mic" />
      <i aria-hidden="true" />
    </button>
  );
};

/** Moves while it listens. */
export const VoiceWave = () => (
  <span className="v-wave" aria-hidden="true">
    <i />
    <i />
    <i />
    <i />
  </span>
);

/** What someone may have to choose: another language, or the recognizer of the browser's maker. */
export const VoiceChoices = ({ voice, t }: { voice: Voice; t: VoiceText }) => {
  const { listening } = voiceIs(voice);
  return (
    <>
      {listening && voice.missing && (
        <div className="v-more">
          <Button onClick={() => voice.choose(voice.spoken!)}>
            {t('switch', { language: languageName(voice.spoken!) })}
          </Button>
          <span>{t('switchNote')}</span>
        </div>
      )}
      {listening && !voice.automatic && (
        <div className="v-more">
          <Menu
            aria-label={t('language')}
            {...(voice.spoken && { value: voice.spoken })}
            items={spoken.map((value) => ({ value, label: languageName(value) }))}
            onValueChange={voice.choose}
          />
        </div>
      )}
      {['fetching', 'slow', 'missing'].includes(voice.state) && voice.maker && (
        <div className="v-more">
          <Button onClick={voice.startOnline}>{t('online', { maker: voice.maker })}</Button>
          <span>{t('onlineNote')}</span>
        </div>
      )}
    </>
  );
};
