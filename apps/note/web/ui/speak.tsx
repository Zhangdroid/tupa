import { useRegion, useTranslations } from '@tupa/app-web/i18n';
import { useDictation, VoiceChoices, voiceIs, VoiceWave } from '@tupa/voice';
import type { Editor } from '@tiptap/react';
import { closeHistory } from '@tiptap/pm/history';
import type { Transaction } from '@tiptap/pm/state';
import { useCallback, useEffect, useRef, useState } from 'react';

/** How long a message stays that nobody can do anything about. */
const brief = 8000;
/** Chinese and Japanese put no space between words. */
const tight = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{P}]$/u;

/**
 * Speech becomes words where the cursor is. They stand in the note while someone speaks, and undo takes all of
 * them back at once.
 */
export function useSpeaking(editor: Editor, onStart: () => void) {
  /** Where the words of this time stand. Typing elsewhere in the note moves them. */
  const place = useRef<{ from: number; to: number; text: string }>(undefined);
  const own = useRef(false);
  const write = useCallback(
    (change: (tr: Transaction) => void) => {
      const { tr } = editor.state;
      change(tr);
      own.current = true;
      editor.view.dispatch(tr);
      own.current = false;
    },
    [editor],
  );
  const onText = useCallback(
    (heard: string) => {
      const at = place.current;
      if (!at || editor.isDestroyed || heard === at.text) return;
      const $from = editor.state.doc.resolve(at.from);
      const before = $from.parent.textBetween(0, $from.parentOffset, undefined, ' ');
      const words = heard.trim();
      const space = before && !/\s$/.test(before) && !(tight.test(before) && tight.test(words[0]!));
      const text = words && (space ? ' ' : '') + words;
      write((tr) => {
        if (text) tr.insertText(text, at.from, at.to);
        else tr.delete(at.from, at.to);
        tr.setMeta('addToHistory', false).scrollIntoView();
      });
      place.current = { from: at.from, to: at.from + text.length, text };
    },
    [editor, write],
  );
  const voice = useDictation({ language: useRegion(), onText });
  const { listening, busy: isBusy } = voiceIs(voice);

  useEffect(() => {
    const follow = ({ transaction }: { transaction: Transaction }) => {
      const at = place.current;
      if (!at || own.current || !transaction.docChanged) return;
      const from = transaction.mapping.map(at.from, 1);
      place.current = { ...at, from, to: Math.max(from, transaction.mapping.map(at.to, -1)) };
    };
    editor.on('transaction', follow);
    return () => void editor.off('transaction', follow);
  }, [editor]);

  // The guesses on the way are no steps to undo. What was heard in the end is one.
  useEffect(() => {
    const at = place.current;
    if (isBusy || !at) return;
    place.current = undefined;
    if (editor.isDestroyed || at.from === at.to) return;
    const said = editor.state.doc.slice(at.from, at.to);
    write((tr) => tr.delete(at.from, at.to).setMeta('addToHistory', false));
    write((tr) => closeHistory(tr.replaceRange(at.from, at.from, said)));
  }, [isBusy, editor, write]);

  const begin =
    (listen: typeof voice.start): typeof voice.start =>
    () => {
      onStart();
      if (editor.isActive('codeBlock')) editor.commands.setTextSelection(editor.state.selection.to);
      const { to, $to } = editor.state.selection;
      // A chosen card has no words of its own.
      if (!$to.parent.inlineContent) return;
      place.current = { from: to, to, text: '' };
      listen();
    };
  return {
    ...voice,
    ...{ listening, isBusy },
    start: begin(voice.start),
    startOnline: begin(voice.startOnline),
  };
}
export type Speaking = ReturnType<typeof useSpeaking>;

/** What the microphone is doing, and what someone can choose meanwhile. */
export function Heard({ voice }: { voice: Speaking }) {
  const t = useTranslations('voice');
  const { state, listening, isBusy } = voice;
  const [isOld, setOld] = useState(false);
  useEffect(() => {
    setOld(false);
    if (isBusy || state === 'idle') return;
    const timer = setTimeout(() => setOld(true), state === 'missing' ? brief * 2 : brief);
    return () => clearTimeout(timer);
  }, [state, isBusy]);
  if (state === 'idle' || isOld) return null;
  return (
    <div className="n-strip" data-heard="">
      <p role="status">
        {listening && <VoiceWave />}
        {t(`state.${state}`, { maker: voice.maker! })}
      </p>
      <VoiceChoices voice={voice} t={t} />
    </div>
  );
}
