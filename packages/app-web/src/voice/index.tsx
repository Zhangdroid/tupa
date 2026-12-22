import { useCallback, useEffect, useRef, useState } from 'react';

// Speech becomes text on this device or not at all. Browsers that can only send the voice to a
// company get no microphone button. The keyboard of a phone has its own.

type Where = { langs: string[]; processLocally: true };
interface Recognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally: boolean;
  start(): void;
  stop(): void;
  abort(): void;
}
interface Speech {
  new (): Recognition;
  available?(where: Where): Promise<'unavailable' | 'downloadable' | 'downloading' | 'available'>;
  install?(where: Where): Promise<boolean>;
}
type Results = ArrayLike<ArrayLike<{ transcript: string }>>;

/** Other browsers built on Chromium have the name but not the recognizer, and the page crashes. */
const speech = () => {
  const { userAgentData } = navigator as { userAgentData?: { brands: { brand: string }[] } };
  return userAgentData?.brands.some(({ brand }) => brand === 'Google Chrome')
    ? (globalThis as { SpeechRecognition?: Speech }).SpeechRecognition
    : undefined;
};

/** `language` is a full tag such as 'en-US'. `onText` gets everything heard so far. */
export function useDictation({
  language,
  onText,
}: {
  language: string;
  onText: (text: string) => void;
}) {
  const [able, setAble] = useState(false);
  const [state, setState] = useState<'idle' | 'listening' | 'failed'>('idle');
  const running = useRef<Recognition>(undefined);
  const latest = useRef(onText);
  useEffect(() => {
    latest.current = onText;
  });

  useEffect(() => {
    let current = true;
    setAble(false);
    void speech()
      ?.available?.({ langs: [language], processLocally: true })
      .then(
        (found) => current && setAble(found !== 'unavailable'),
        () => {},
      );
    return () => {
      current = false;
      running.current?.abort();
    };
  }, [language]);

  const start = useCallback(async () => {
    const Speech = speech();
    if (!Speech || running.current) return;
    const recognition = new Speech();
    running.current = recognition;
    setState('listening');
    let heard = false;
    let failed = false;
    recognition.lang = language;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.processLocally = true;
    recognition.addEventListener('result', (event) => {
      const { results } = event as Event & { results: Results };
      heard = true;
      latest.current(
        Array.from(results, (result) => result[0]?.transcript ?? '')
          .join('')
          .trim(),
      );
    });
    recognition.addEventListener('error', () => (failed = true));
    recognition.addEventListener('end', () => {
      running.current = undefined;
      setState(failed && !heard ? 'failed' : 'idle');
    });
    try {
      // The words of a language may have to be fetched first. Only the browser does that.
      await Speech.install?.({ langs: [language], processLocally: true });
      recognition.start();
    } catch {
      running.current = undefined;
      setState('failed');
    }
  }, [language]);

  const stop = useCallback(() => running.current?.stop(), []);
  return { able, state, start, stop };
}
