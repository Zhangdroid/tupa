import { Extension, type Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
import { putBlock } from './blocks';

const columns = 2;
const rows = 3;

/** A small table where the cursor is, or below the thing in which it is. The cursor waits in its first cell. */
export function insertTable(editor: Editor) {
  const { schema } = editor;
  const cells = (name: 'tableHeader' | 'tableCell') =>
    Array.from({ length: columns }, () => schema.nodes[name]!.createAndFill()!);
  const table = schema.node(
    'table',
    null,
    Array.from({ length: rows }, (_, at) =>
      schema.node('tableRow', null, cells(at ? 'tableCell' : 'tableHeader')),
    ),
  );
  putBlock(editor, table, true);
}

/** Takes the row with the cursor out, and with the last row the table. */
export function removeRow(editor: Editor) {
  const { $from } = editor.state.selection;
  const depth = depthOf(editor, 'table');
  if (depth === undefined) return;
  if ($from.node(depth).childCount === 1) return void editor.chain().focus().deleteTable().run();
  // The first line is the head of every table, so the next one takes its place.
  const isHead = $from.index(depth) === 0;
  const steps = editor.chain().focus().deleteRow();
  (isHead ? steps.toggleHeaderRow() : steps).run();
}

export function removeColumn(editor: Editor) {
  const depth = depthOf(editor, 'table');
  if (depth === undefined) return;
  const isLast = editor.state.selection.$from.node(depth).firstChild?.childCount === 1;
  const steps = editor.chain().focus();
  (isLast ? steps.deleteTable() : steps.deleteColumn()).run();
}

function depthOf(editor: Editor, name: string) {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth--)
    if ($from.node(depth).type.name === name) return depth;
  return undefined;
}

/** Enter goes to the cell below, as in every table. In the last row it makes a new one. */
export const TableKeys = Extension.create({
  name: 'tableKeys',
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const { editor } = this;
        const table = depthOf(editor, 'table');
        if (table === undefined || editor.state.selection instanceof CellSelection) return false;
        const { $from } = editor.state.selection;
        const [row, column] = [$from.index(table), $from.index(table + 1)];
        if (row === $from.node(table).childCount - 1 && !editor.commands.addRowAfter()) return true;
        const { doc, tr } = editor.state;
        const start = $from.start(table);
        const node = doc.resolve(start).parent;
        let at = start;
        for (let i = 0; i <= row; i++) at += node.child(i).nodeSize;
        const next = node.child(row + 1);
        at += 1;
        for (let i = 0; i < Math.min(column, next.childCount - 1); i++)
          at += next.child(i).nodeSize;
        const inside = next.child(Math.min(column, next.childCount - 1));
        const end = TextSelection.near(tr.doc.resolve(at + inside.nodeSize - 1), -1);
        editor.view.dispatch(tr.setSelection(end).scrollIntoView());
        return true;
      },
    };
  },
});
