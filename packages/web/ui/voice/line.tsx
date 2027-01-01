import { calm, Grow, TextArea } from '@tupa/controls';
import { MicButton, VoiceChoices, voiceIs, VoiceWave, type Voice } from '@tupa/voice';
import { type ComponentProps, type RefObject, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';

/**
 * One line that is written or said, and what the voice has to say about it. Setting `data-settles`
 * on the element in `box` shows for a moment that the words became something else.
 */
export function VoiceLine({
  voice,
  box,
  onSpeak,
  example,
  error,
  idle,
  isList = false,
  onChange,
  ...line
}: Omit<ComponentProps<typeof TextArea>, 'rows' | 'onChange' | 'error' | 'value' | 'example'> & {
  example: ComponentProps<typeof TextArea>['example'];
  value: string;
  voice: Voice;
  box: RefObject<HTMLDivElement | null>;
  /** Someone is about to speak. */
  onSpeak?: () => void;
  onChange: (text: string) => void;
  error?: string | null;
  /** What stands below while the voice has nothing to say. */
  idle?: string | undefined;
  /** Several lines are several things, which a semicolon keeps apart. */
  isList?: boolean;
}) {
  const t = useTranslations('voice');
  const { listening, busy } = voiceIs(voice);
  // While the voice runs, the line is the only sign of it.
  const problem = busy ? null : error;
  const status =
    problem ?? (voice.state !== 'idle' && t(`state.${voice.state}`, { maker: voice.maker! }));
  return (
    <>
      <div
        className="a-line"
        ref={box}
        data-voice={voice.able || undefined}
        onAnimationEnd={() => box.current?.removeAttribute('data-settles')}
      >
        <TextArea
          rows={1}
          maxLength={300}
          lang={useLocale()}
          enterKeyHint="done"
          {...line}
          example={listening ? t('speak') : example}
          error={problem}
          readOnly={listening}
          onChange={({ target: { value } }) => {
            // Whoever types no longer needs to know why nothing was heard.
            if (!busy) voice.stop();
            const text = isList ? value.replace(/\s*\n+\s*(?=\S)/g, '; ') : value;
            onChange(text.replaceAll('\n', ' '));
          }}
          onKeyDown={(event) => {
            // An app can have its own use for a key.
            line.onKeyDown?.(event);
            if (event.defaultPrevented) return;
            // Enter also ends a word that is being composed, such as in Chinese.
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            box.current
              ?.closest('dialog')
              ?.querySelector<HTMLButtonElement>('.a-form-actions .t-button:last-child')
              ?.click();
          }}
        />
        {voice.able && <MicButton voice={voice} t={t} onSpeak={onSpeak} />}
      </div>
      <Grow>
        <p className="a-line-status" role="status" data-problem={problem ? '' : undefined}>
          {listening && <VoiceWave />}
          {status || idle}
        </p>
        <VoiceChoices voice={voice} t={t} />
      </Grow>
    </>
  );
}

/** Examples that write themselves, one after the other. */
export function useTyped(examples: readonly string[], running: boolean) {
  const [at, setAt] = useState({ example: 0, length: 0 });
  const text = examples[at.example % examples.length] ?? '';
  const still = !running || calm();
  useEffect(() => {
    if (still) return;
    const written = at.length >= text.length;
    const timer = setTimeout(
      () =>
        setAt(written ? { example: at.example + 1, length: 0 } : { ...at, length: at.length + 1 }),
      written ? 1800 : 40,
    );
    return () => clearTimeout(timer);
  }, [at, still, text]);
  // Let the browser measure every translation at the actual width, with the
  // chosen font. All previews share one cell, including between examples.
  return (
    <span className="a-examples">
      {examples.map((line) => (
        <span key={line} aria-hidden="true">
          {line}
        </span>
      ))}
      <span>{still ? text : text.slice(0, at.length)}</span>
    </span>
  );
}
