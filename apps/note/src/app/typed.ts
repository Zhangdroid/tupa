import type { EditorView } from '@tiptap/pm/view';
import type { Editor } from '@tiptap/react';

/** One key that someone pressed before the note could take it. */
export type Pressed = Pick<KeyboardEvent, 'key' | 'keyCode' | 'shiftKey'>;

/** Keys without a letter that change what the next letters do. Escape still closes a sheet. */
const named = new Set(['Tab', 'Enter', 'Backspace']);
/** A slow device may need seconds until a sheet is gone. Whatever went wrong by then, the keys work again. */
const longest = 15_000;

let pressed: Pressed[] = [];
let timer: ReturnType<typeof setTimeout>;

const keep = (event: KeyboardEvent) => {
  const { key, keyCode, shiftKey } = event;
  if (event.metaKey || event.ctrlKey || event.isComposing) return;
  if (key.length > 1 && !named.has(key)) return;
  pressed.push({ key, keyCode, shiftKey });
  event.preventDefault();
  event.stopPropagation();
};
const stop = () => {
  clearTimeout(timer);
  window.removeEventListener('keydown', keep, true);
};

/** Keeps the first keys of someone who types while the note is still on its way. */
export function keepTyping() {
  stop();
  pressed = [];
  window.addEventListener('keydown', keep, true);
  timer = setTimeout(stop, longest);
}

/** Presses the keys again, one after the other, so that Tab still leads to the next cell of a table. */
export function pressAgain(
  view: Pick<EditorView, 'state' | 'dispatch' | 'someProp'>,
  keys: readonly Pressed[],
) {
  for (const one of keys) {
    const event = { ...one, type: 'keydown', preventDefault() {} } as unknown as KeyboardEvent;
    const real = view as EditorView;
    if (view.someProp('handleKeyDown', (handle) => handle(real, event) || undefined)) continue;
    const { from, to, empty, $from } = view.state.selection;
    if (one.key === 'Backspace') {
      // The browser takes a letter out by itself, so no command does it.
      const last = /.$/su.exec($from.nodeBefore?.text ?? '')?.[0].length ?? 0;
      if (!empty || last) view.dispatch(view.state.tr.delete(empty ? from - last : from, to));
    } else if (one.key.length === 1) {
      const write = () => view.state.tr.insertText(one.key, from, to);
      const isTaken = view.someProp(
        'handleTextInput',
        (handle) => handle(real, from, to, one.key, write) || undefined,
      );
      if (!isTaken) view.dispatch(write());
    }
  }
}

/** Puts the cursor into the note, with what was typed until now. */
export function writeOn(editor: Editor) {
  stop();
  editor.view.focus();
  const keys = pressed;
  pressed = [];
  pressAgain(editor.view, keys);
}
