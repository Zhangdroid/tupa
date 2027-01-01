import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';

/** What someone types behind a `/` or an `@`, while the list for it is open. */
export interface Asked {
  sign: '/' | '@';
  /** Where the sign stands, and the cursor behind the words. */
  from: number;
  to: number;
  q: string;
}
export const asking = new PluginKey<Asked | null>('asking');

const signs: Record<string, Asked['sign']> = {
  ...{ '/': '/', '／': '/', '@': '@', '＠': '@' },
  // What the key of the slash writes while Chinese is typed.
  '、': '/',
};
export const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{P}]$/u;
const longest = 40;

/** A sign that someone has just typed at the beginning of a word. */
function begun({ selection, storedMarks }: EditorState): Asked | null {
  const { $from, empty, from } = selection;
  if (!empty || !$from.parent.isTextblock || $from.parent.type.name === 'codeBlock') return null;
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, ' ');
  const typed = before.at(-1) ?? '';
  const sign = signs[typed];
  if (!sign || (storedMarks ?? $from.marks()).some(({ type }) => type.name === 'code')) return null;
  const words = before.slice(0, -1);
  // An address, a date or “and/or” is typed as it is. Chinese has no space before a name.
  const isFree = !words || /\s$/.test(words) || (sign === '@' && cjk.test(words));
  if (!isFree || (typed === '、' && words.trim())) return null;
  return { sign, from: from - 1, to: from, q: '' };
}

/** What stands behind the sign by now, or nothing once the cursor has left it. */
function goneOn(asked: Asked, tr: Transaction, { doc, selection }: EditorState): Asked | null {
  const { pos: from, deleted } = tr.mapping.mapResult(asked.from, 1);
  const { $from, empty, from: to } = selection;
  if (deleted || !empty || to <= from || from < $from.start()) return null;
  const words = doc.textBetween(from, to, '\n', '\n');
  const q = words.slice(1);
  if (signs[words[0]!] !== asked.sign || q.length > longest || /^\s|\n/.test(q)) return null;
  return { ...asked, from, to, q };
}

/** Knows what is typed behind a sign. The page shows the list and takes its keys first. */
export const Suggest = Extension.create<{ onKey: (event: KeyboardEvent) => boolean }>({
  name: 'suggest',
  // Before Enter makes a new line.
  priority: 2000,
  addOptions: () => ({ onKey: () => false }),
  addProseMirrorPlugins() {
    const { onKey } = this.options;
    return [
      new Plugin<Asked | null>({
        key: asking,
        state: {
          init: () => null,
          apply(tr, asked, old, state) {
            if (tr.getMeta(asking) === null) return null;
            if (asked) return goneOn(asked, tr, state);
            const isTyped =
              tr.docChanged &&
              tr.doc.content.size > old.doc.content.size &&
              !tr.getMeta('history$') &&
              !/paste|drop/.test(String(tr.getMeta('uiEvent'))) &&
              tr.getMeta('addToHistory') !== false;
            return isTyped ? begun(state) : null;
          },
        },
        props: {
          handleKeyDown: (view, event) =>
            !view.composing && Boolean(asking.getState(view.state)) && onKey(event),
          handleDOMEvents: {
            blur: (view) => {
              if (asking.getState(view.state)) view.dispatch(view.state.tr.setMeta(asking, null));
              return false;
            },
          },
        },
      }),
    ];
  },
});
