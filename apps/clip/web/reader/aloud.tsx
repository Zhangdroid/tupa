import { useTranslations } from '@tupa/app-web/i18n';
import {
  nextRate,
  Speaker,
  voicesFor,
  type Measure,
  type Phase,
  type Sentence,
} from '@tupa/app-web/reading';
import { calm, toast } from '@tupa/controls';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { type } from './type';

/** Reads a page aloud. The sentence has a light on it, and the page follows. */
export function useAloud(
  flow: RefObject<HTMLElement | null>,
  map: RefObject<Measure | undefined>,
  language: string,
) {
  const t = useTranslations('reading.aloud');
  const [phase, setPhase] = useState<Phase>('off');
  const [spoken, setSpoken] = useState<Sentence>();
  const speaker = useRef<Speaker>(undefined);
  const { rate, voice } = type.use();
  useEffect(() => {
    // Chrome only looks for its voices when it is asked.
    void voicesFor(language);
    const made = new Speaker(
      { language, sections: [{ start: 0, make: () => flow.current! }] },
      ({ phase, sentence }) => {
        setPhase(phase);
        setSpoken(phase === 'off' ? undefined : sentence);
      },
      type.get,
      () => toast(t('noVoice')),
    );
    speaker.current = made;
    return () => made.stop();
  }, [flow, language, t]);
  useEffect(() => {
    if (speaker.current?.phaseNow === 'on') speaker.current.resume();
  }, [rate, voice]);
  useEffect(() => {
    const range = spoken && map.current?.range(spoken.from, spoken.to);
    if (!range) return;
    if ('highlights' in CSS) CSS.highlights.set('cl-voice', new Highlight(range));
    const { top, bottom } = range.getBoundingClientRect();
    // Below the bar, and above the buttons of the voice.
    if (top < 80 || bottom > innerHeight - 90)
      scrollTo({
        ...{ top: scrollY + top - innerHeight * 0.25, behavior: calm() ? 'instant' : 'smooth' },
      });
    return () => void CSS.highlights?.delete('cl-voice');
  }, [spoken, map]);
  const start = useCallback(
    async (from: number) => {
      if ((await voicesFor(language)).length) speaker.current!.start(from);
      else toast(t('noVoice'));
    },
    [language, t],
  );
  return { phase, start, speaker };
}

/** How the voice goes on, how fast, and the way to stop it. */
export function AloudPill({ phase, speaker }: ReturnType<typeof useAloud>) {
  const t = useTranslations('reading.aloud');
  const { rate } = type.use();
  if (phase === 'off') return null;
  const isOn = phase === 'on';
  return (
    <div className="a-pill" role="group" aria-label={t('listen')}>
      <button
        type="button"
        onClick={() => (isOn ? speaker.current!.pause() : speaker.current!.resume())}
      >
        {t(isOn ? 'pause' : 'resume')}
      </button>
      <button
        type="button"
        aria-label={t('rate')}
        onClick={() => type.set({ rate: nextRate(rate) })}
      >
        {t('times', { rate })}
      </button>
      <button type="button" onClick={() => speaker.current!.stop()}>
        {t('stop')}
      </button>
    </div>
  );
}
