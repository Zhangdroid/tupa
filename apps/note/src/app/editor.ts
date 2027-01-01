import { Extension, type Editor } from '@tiptap/core';
import { TaskItem } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import { Selection, TextSelection } from '@tiptap/pm/state';
import { extensionsWith } from '../core/document';
import type { Thing } from '../core/things';
import { pageDepth, putBlock } from './blocks';
import { CalloutWithView, FoldKeys, FoldWithView } from './fold';
import { LineKeys } from './lines';
import { cjk, Suggest } from './suggest';
import { TableKeys } from './tables';
import { CardWithView, justIn, WordWithView } from './thing-card';

/** What the editor asks the page for. */
export interface Asks {
  insert: () => void;
  onKey: (event: KeyboardEvent) => boolean;
  files: (files: File[]) => void;
}

const isPicture = ({ type, name }: File) => type.startsWith('image/') || /\.hei[cf]$/i.test(name);

/** Everything a note can hold, as it looks and behaves on this page. */
export function extensionsFor(words: { placeholder: string; box: string }, asks: () => Asks) {
  const own = Extension.create({
    name: 'tupa',
    addKeyboardShortcuts: () => ({
      'Mod-k': () => {
        asks().insert();
        return true;
      },
    }),
  });
  return [
    ...extensionsWith(CardWithView, WordWithView, CalloutWithView, FoldWithView).map((extension) =>
      extension.name === 'taskItem'
        ? TaskItem.configure({
            nested: true,
            a11y: { checkboxLabel: (node) => node.firstChild?.textContent || words.box },
          })
        : extension,
    ),
    Placeholder.configure({ placeholder: words.placeholder, showOnlyWhenEditable: false }),
    own,
    TableKeys,
    LineKeys,
    FoldKeys,
    Suggest.configure({ onKey: (event) => asks().onKey(event) }),
  ];
}

/** Files that are pasted or dropped. Everything else goes the usual way. */
export const takeFiles = (list: FileList | undefined, asks: Asks) => {
  const files = [...(list ?? [])].filter(isPicture);
  if (files.length) asks.files(files);
  return files.length > 0;
};

/** A card where a line is empty, and a word inside a sentence. */
export function insertThing(
  editor: Editor,
  thing: Pick<Thing, 'type' | 'zoneId' | 'id'>,
  title: string,
) {
  const { state } = editor;
  const { $from, $to } = state.selection;
  const attrs = { type: thing.type, zoneId: thing.zoneId, id: thing.id, title };
  const isEmptyLine = $from.parent.type.name === 'paragraph' && !$from.parent.childCount;
  const isLine = isEmptyLine && $from.depth === pageDepth($from, true) + 1;
  if (!isLine && $from.parent.inlineContent && $from.parent.type.name !== 'codeBlock') {
    const after = $to.parent.textBetween($to.parentOffset, $to.parent.content.size, undefined, ' ');
    const before = $from.parent.textBetween(0, $from.parentOffset, undefined, ' ');
    // Chinese has no spaces between words.
    const needsSpace = before && !/\s$/.test(before) && !cjk.test(before);
    editor
      .chain()
      .focus()
      .insertContent([
        ...(needsSpace ? [{ type: 'text', text: ' ' }] : []),
        { type: 'word', attrs },
        ...(/^\s/.test(after) || cjk.test(before) ? [] : [{ type: 'text', text: ' ' }]),
      ])
      .run();
    return;
  }
  justIn.add(thing.id);
  putBlock(editor, state.schema.node('card', attrs));
}

/** Someone who has only read so far means the end of the note. */
export function goToEnd(editor: Editor) {
  const { tr, doc, schema } = editor.state;
  const last = doc.lastChild;
  if (last?.type.name !== 'paragraph' || last.childCount)
    tr.insert(doc.content.size, schema.node('paragraph'));
  tr.setSelection(TextSelection.atEnd(tr.doc));
  editor.view.dispatch(tr);
}

/** Puts the cursor behind the last words without choosing a card, as far as there are words. */
export function leaveCard({ state, view }: Editor) {
  const end = Selection.atEnd(state.doc);
  const words = end instanceof TextSelection ? end : Selection.findFrom(end.$from, -1, true);
  if (words) view.dispatch(state.tr.setSelection(words).setMeta('addToHistory', false));
}
