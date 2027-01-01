import { Editor } from '@tiptap/core';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { describe, expect, it } from 'vite-plus/test';
import { serialize } from '../core/markdown';
import { extensionsFor } from './editor';
import { pressAgain } from './typed';

const codes: Record<string, number> = { Backspace: 8, Tab: 9, Enter: 13 };

/** What the note holds after these keys. No browser is needed for it. */
function write(keys: string[], begin: (editor: Editor) => void = () => {}) {
  const editor = new Editor({
    element: null,
    content: { type: 'doc', content: [{ type: 'paragraph' }] },
    extensions: extensionsFor({ placeholder: '', box: '' }, () => ({
      insert() {},
      files() {},
      onKey: () => false,
    })),
  });
  begin(editor);
  const view = {
    get state(): EditorState {
      return editor.state;
    },
    dispatch: (tr: Transaction) => editor.view.dispatch(tr),
    someProp(name: string, run: (handle: unknown) => unknown) {
      for (const plugin of editor.extensionManager.plugins) {
        const handle = (plugin.props as Record<string, unknown>)[name];
        const found = handle && run((handle as () => void).bind(plugin));
        if (found) return found;
      }
      return undefined;
    },
  } as unknown as EditorView;
  pressAgain(
    view,
    keys.flatMap((some) =>
      (codes[some] ? [some] : some.split('')).map((key) => ({
        ...{ key, keyCode: codes[key] ?? 0, shiftKey: false },
      })),
    ),
  );
  return serialize(editor.state.doc).trim();
}

describe('keys that were pressed before the note could take them', () => {
  it('fill the cells of a table one after the other', () => {
    const text = write(
      ['Crossing', 'Tab', 'Costs', 'Tab', 'Ferry', 'Tab', '12'],
      (editor) => void editor.commands.insertTable({ rows: 3, cols: 2, withHeaderRow: true }),
    );
    expect(text).toMatch(/\| Crossing \| Costs \|\n.*\n\| Ferry \| 12 \|/);
  });
  it('make new lines and take letters out', () => {
    expect(write(['Milk', 'Enter', 'Teaa', 'Backspace'])).toBe('Milk\n\nTea');
  });
  it('turn signs into a list as always', () => {
    expect(write(['- Milk', 'Enter', 'Tea'])).toBe('- Milk\n- Tea');
  });
});
