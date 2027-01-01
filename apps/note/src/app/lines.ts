import { Extension, type Editor } from '@tiptap/core';
import { Fragment } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { NodeSelection, TextSelection, type EditorState } from '@tiptap/pm/state';
import { calm } from '@tupa/controls';
import { blockAt, copyBlock } from './blocks';
import { easing } from './glide';

/** The line with the cursor: the innermost item of a list, or else a whole paragraph, card or table. */
function lineAt(state: EditorState) {
  const $pos = state.doc.resolve(blockAt({ state })?.pos ?? 0);
  return { parent: $pos.parent, index: $pos.index(), start: $pos.start() };
}

/** Whether there is another line of the same list to change places with. */
export function canMove({ state }: Editor, by: -1 | 1) {
  const { parent, index } = lineAt(state);
  return index < parent.childCount && Boolean(parent.maybeChild(index + by));
}

/** The line changes places with the one above or below it, with everything that hangs on it. */
export function moveLine(editor: Editor, by: -1 | 1) {
  if (!canMove(editor, by)) return false;
  const { state, view } = editor;
  const { parent, index, start } = lineAt(state);
  const upper = Math.min(index, index + by);
  const [first, second] = [parent.child(upper), parent.child(upper + 1)];
  let from = start;
  for (let i = 0; i < upper; i++) from += parent.child(i).nodeSize;
  const boxes = () => {
    const list = view.domAtPos(start).node as HTMLElement;
    return [list.children[upper], list.children[upper + 1]].map((one) => ({
      one,
      y: one?.getBoundingClientRect().top ?? 0,
    }));
  };
  const before = boxes();
  const tr = state.tr.replaceWith(
    from,
    from + first.nodeSize + second.nodeSize,
    Fragment.from([second, first]),
  );
  const { selection } = state;
  const way = by < 0 ? -first.nodeSize : second.nodeSize;
  if (selection instanceof TextSelection)
    tr.setSelection(TextSelection.create(tr.doc, selection.anchor + way, selection.head + way));
  else tr.setSelection(NodeSelection.create(tr.doc, selection.from + way));
  // One step back undoes the move and not the words before it.
  view.dispatch(closeHistory(tr).scrollIntoView());
  if (calm()) return true;
  const after = boxes();
  // The upper one now was the lower one before.
  for (const [now, then] of [
    [after[0], before[1]],
    [after[1], before[0]],
  ] as const)
    now?.one?.animate([{ transform: `translateY(${then!.y - now.y}px)` }, { transform: 'none' }], {
      duration: 280,
      easing,
    });
  return true;
}

/** As in every editor on a computer. */
export const LineKeys = Extension.create({
  name: 'lineKeys',
  addKeyboardShortcuts() {
    return {
      'Alt-ArrowUp': () => moveLine(this.editor, -1),
      'Alt-ArrowDown': () => moveLine(this.editor, 1),
      'Mod-d': () => {
        const block = blockAt(this.editor);
        if (block) copyBlock(this.editor, block);
        return Boolean(block);
      },
    };
  },
});
