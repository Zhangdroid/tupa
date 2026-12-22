import { useCallback, useEffect, useRef, useState } from 'react';
import { Dictation, recognizer, type VoiceState } from './dictation';

export type { VoiceState };

/**
 * `language` is a tag such as 'en-US'. `onText` gets everything heard so far. `maker` is who gets
 * the voice after `startOnline`, so say so before someone chooses it.
 */
export function useDictation({
  language,
  onText,
}: {
  language: string;
  onText: (text: string) => void;
}) {
  const [found, setFound] = useState<ReturnType<typeof recognizer>>();
  const [state, setState] = useState<VoiceState>('idle');
  const dictation = useRef<Dictation>(undefined);
  const latest = useRef(onText);
  useEffect(() => {
    latest.current = onText;
  });

  useEffect(() => {
    const here = recognizer();
    setFound(here);
    if (!here) return;
    const current = new Dictation(here.Speech, language, {
      state: setState,
      text: (text) => latest.current(text),
    });
    dictation.current = current;
    return () => current.cancel();
  }, [language]);

  const start = useCallback(() => void dictation.current?.start(), []);
  const startOnline = useCallback(() => dictation.current?.startOnline(), []);
  const stop = useCallback(() => dictation.current?.stop(), []);
  return { able: Boolean(found), maker: found?.maker, state, start, startOnline, stop };
}
