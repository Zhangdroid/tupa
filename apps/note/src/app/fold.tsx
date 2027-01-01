import { useTranslations } from '@tupa/app-web/i18n';
import { Icon } from '@tupa/controls';
import { Extension, type Editor } from '@tiptap/core';
import type { Node } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import type { CSSProperties } from 'react';
import { Callout, Fold } from '../core/document';
import { turnInto } from './blocks';
import { rowsOf } from './glide';

/** Marks a change that only this screen sees. */
export const onScreen = 'onScreen';

function setOpen(editor: Editor, pos: number, fold: Node, open: boolean) {
  const { tr, selection } = editor.state;
  tr.setNodeAttribute(pos, 'open', open).setMeta('addToHistory', false).setMeta(onScreen, true);
  const end = pos + 1 + fold.firstChild!.nodeSize - 1;
  // The cursor never waits where nobody sees it.
  if (!open && selection.to > end && selection.from < pos + fold.nodeSize)
    tr.setSelection(TextSelection.create(tr.doc, end));
  const settle = rowsOf(editor);
  editor.view.dispatch(tr);
  requestAnimationFrame(settle);
}

function FoldView({ node, editor, getPos, selected }: NodeViewProps) {
  const t = useTranslations('fold');
  const { open } = node.attrs;
  return (
    <NodeViewWrapper
      className="n-fold"
      data-open={open ? '' : undefined}
      data-selected={selected || undefined}
      style={{ '--name': JSON.stringify(t('title')) } as CSSProperties}
    >
      <button
        type="button"
        contentEditable={false}
        aria-expanded={open}
        aria-label={t(open ? 'hide' : 'show')}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen(editor, getPos() ?? 0, node, !open)}
      >
        <Icon name="right" />
      </button>
      <NodeViewContent />
    </NodeViewWrapper>
  );
}

function CalloutView({ selected }: NodeViewProps) {
  return (
    <NodeViewWrapper className="n-callout" data-selected={selected || undefined}>
      <span contentEditable={false}>
        <Icon name="idea" />
      </span>
      <NodeViewContent />
    </NodeViewWrapper>
  );
}

export const FoldWithView = Fold.extend({ addNodeView: () => ReactNodeViewRenderer(FoldView) });
export const CalloutWithView = Callout.extend({
  addNodeView: () => ReactNodeViewRenderer(CalloutView),
});

/** Where the cursor is in a fold: in its title, or at the beginning of its first line. */
function placeIn(editor: Editor) {
  const { $from, empty } = editor.state.selection;
  if ($from.parent.type.name === 'foldTitle')
    return { isTitle: true, empty, $from, pos: $from.before(-1), fold: $from.node(-1) };
  if (!empty || $from.parentOffset || $from.depth < 2) return undefined;
  const fold = $from.node(-1);
  return fold.type.name === 'fold' && $from.index(-1) === 1
    ? { isTitle: false, empty, $from, pos: $from.before(-1), fold }
    : undefined;
}

export const FoldKeys = Extension.create({
  name: 'foldKeys',
  priority: 1000,
  addKeyboardShortcuts() {
    const { editor } = this;
    return {
      Enter: () => {
        const at = placeIn(editor);
        if (!at?.isTitle) return false;
        const { $from, pos, fold } = at;
        const { schema, tr, selection } = editor.state;
        const first = fold.child(1);
        const isBlank = first.type.name === 'paragraph' && !first.childCount;
        if (!fold.firstChild!.childCount && fold.childCount === 2 && isBlank) {
          turnInto(editor, 'text');
          return true;
        }
        // At the beginning it makes room above, as everywhere.
        if (at.empty && !$from.parentOffset && fold.firstChild!.childCount) {
          editor.view.dispatch(tr.insert(pos, schema.node('paragraph')).scrollIntoView());
          return true;
        }
        if (!selection.empty) tr.deleteSelection();
        const title = tr.doc.nodeAt(pos)!.firstChild!;
        const cut = tr.selection.$from.parentOffset;
        const rest = title.content.cut(cut);
        const body = pos + 1 + title.nodeSize;
        if (rest.size || !isBlank) tr.insert(body, schema.node('paragraph', null, rest));
        if (rest.size) tr.delete(pos + 2 + cut, body - 1);
        const inside = pos + 1 + tr.doc.nodeAt(pos)!.firstChild!.nodeSize + 1;
        tr.setSelection(TextSelection.create(tr.doc, inside));
        tr.setNodeAttribute(pos, 'open', true);
        const settle = rowsOf(editor);
        editor.view.dispatch(tr.scrollIntoView());
        settle();
        return true;
      },
      'Mod-Enter': () => {
        const at = placeIn(editor);
        if (!at?.isTitle) return false;
        setOpen(editor, at.pos, at.fold, !at.fold.attrs.open);
        return true;
      },
      Backspace: () => {
        const at = placeIn(editor);
        if (!at?.empty || at.$from.parentOffset) return false;
        if (at.isTitle) {
          turnInto(editor, 'text');
          return true;
        }
        // Never into the title. An empty line goes away, and the cursor to the end of the title.
        const { tr } = editor.state;
        const { $from, fold, pos } = at;
        if ($from.parent.type.name !== 'paragraph') return false;
        if (!$from.parent.childCount && fold.childCount > 2)
          tr.delete($from.before(), $from.after());
        tr.setSelection(TextSelection.create(tr.doc, pos + fold.firstChild!.nodeSize));
        editor.view.dispatch(tr.scrollIntoView());
        return true;
      },
      Delete: () => {
        const at = placeIn(editor);
        // What is hidden is not taken out by accident.
        return Boolean(
          at?.isTitle && at.empty && at.$from.parentOffset === at.$from.parent.content.size,
        );
      },
    };
  },
});
