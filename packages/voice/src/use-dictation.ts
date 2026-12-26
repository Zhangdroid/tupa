import { useCallback, useEffect, useRef, useState } from 'react';
import { spoken, type Spoken } from '@tupa/spoken-language';
import { Dictation, recognizer, spokenOf, type VoiceState } from './dictation';
import { openMicrophone } from './microphone';

const key = 'tupa.spoken';
/** What someone spoke last here is the best guess for the next time. */
const last = () => {
  try {
    return spoken.find((one) => one === localStorage.getItem(key));
  } catch {
    return undefined;
  }
};

/** What the speakers of a language call it, such as '中文'. */
export const languageName = (language: Spoken) => {
  const name = new Intl.DisplayNames([language], { type: 'language' }).of(language) ?? language;
  return name[0]!.toLocaleUpperCase(language) + name.slice(1);
};

export type Voice = ReturnType<typeof useDictation>;

/**
 * Speech to text. It finds out by itself which language someone speaks.
 *
 * `language` is the tag of the app, such as 'en-US', and only one of the guesses. `onText` gets
 * everything heard so far, and again from the beginning when the language turns out to be another.
 * `maker` is who gets the voice after `startOnline`, so say so before someone chooses it.
 */
export function useDictation({
  language,
  onText,
}: {
  language: string;
  onText: (text: string, spoken: Spoken) => void;
}) {
  const [found, setFound] = useState<ReturnType<typeof recognizer>>();
  const [state, setState] = useState<VoiceState>('idle');
  const [heard, setHeard] = useState<{ language: Spoken; missing: boolean }>();
  const dictation = useRef<Dictation>(undefined);
  const latest = useRef(onText);
  useEffect(() => {
    latest.current = onText;
  });

  useEffect(() => {
    const here = recognizer();
    setFound(here);
    if (!here) return;
    const before = last();
    let now = before ?? spokenOf(language) ?? 'en';
    // The tags of the person come first, because they know the country, such as in 'zh-TW'.
    const tags = [...navigator.languages, language];
    const first = before ? (tags.find((tag) => spokenOf(tag) === before) ?? before) : language;
    const current = new Dictation(
      here.Speech,
      [first, ...tags],
      {
        state: setState,
        text: (text) => latest.current(text, now),
        language: (next, missing) => {
          now = next;
          setHeard({ language: next, missing });
          if (missing) return;
          try {
            localStorage.setItem(key, next);
          } catch {
            // Without storage it guesses anew the next time.
          }
        },
      },
      here.tracks ? openMicrophone : undefined,
    );
    dictation.current = current;
    return () => current.cancel();
  }, [language]);

  const start = useCallback(() => void dictation.current?.start(), []);
  const startOnline = useCallback(() => void dictation.current?.startOnline(), []);
  const stop = useCallback(() => dictation.current?.stop(), []);
  const cancel = useCallback(() => dictation.current?.cancel(), []);
  const choose = useCallback((next: Spoken) => dictation.current?.choose(next), []);
  return {
    able: Boolean(found),
    maker: found?.maker,
    state,
    /** It tells the language by itself. Safari cannot, so there people choose it. */
    automatic: found?.tracks ?? true,
    /** The language that is heard, once someone speaks. */
    spoken: heard?.language,
    /** The browser has to fetch this language first, and only does so for a press: `choose`. */
    missing: heard?.missing ?? false,
    start,
    startOnline,
    stop,
    /** Stops, and what was still being read is lost. */
    cancel,
    choose,
  };
}
