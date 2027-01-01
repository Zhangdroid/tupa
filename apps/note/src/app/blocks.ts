import type { Editor } from '@tiptap/core';
import { Fragment, type Node, type ResolvedPos } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import {
  NodeSelection,
  Selection,
  TextSelection,
  type EditorState,
  type Transaction,
} from '@tiptap/pm/state';
import { liftTarget } from '@tiptap/pm/transform';
import { liftListItem, wrapInList } from '@tiptap/pm/schema-list';

/** What a line can become. */
export const kinds = [
  'text',
  'h1',
  'h2',
  'h3',
  'list',
  'numbers',
  'boxes',
  'fold',
  'quote',
  'callout',
  'code',
] as const;
export type BlockKind = (typeof kinds)[number];

const lists = { list: 'bulletList', numbers: 'orderedList', boxes: 'taskList' } as const;
export const isItem = ({ type }: Node) => type.name === 'listItem' || type.name === 'taskItem';
const isPage = ({ type }: Node) => /^(doc|callout|fold|blockquote)$/.test(type.name);

/** The innermost part of the note that holds whole lines: the note itself, a fold, a callout or a quote. */
export function pageDepth($pos: ResolvedPos, isCard = false) {
  // Whatever hangs in a list, a card stands below it. There it would be a word.
  if (isCard)
    for (let depth = 1; depth <= $pos.depth; depth++)
      if (/List$/.test($pos.node(depth).type.name)) return depth - 1;
  let depth = $pos.depth;
  while (depth > 0 && !isPage($pos.node(depth))) depth--;
  return depth;
}

/** Puts something that needs a line of its own where the cursor is, and goes on below or inside it. */
export function putBlock(editor: Editor, block: Node, isInside = false) {
  const { schema, tr, selection } = editor.state;
  const { $from } = selection;
  const depth = pageDepth($from, block.type.name === 'card');
  const line = $from.depth > depth ? $from.node(depth + 1) : undefined;
  const isEmptyLine = line?.type.name === 'paragraph' && !line.childCount;
  let at = line ? $from.after(depth + 1) : selection.to;
  if (line?.type.name === 'foldTitle') tr.setNodeAttribute($from.before(depth), 'open', true);
  if (isEmptyLine) {
    at = $from.before(depth + 1);
    tr.replaceWith(at, at + line.nodeSize, block);
  } else tr.insert(at, block);
  const below = at + block.nodeSize;
  // There is always a line below to go on writing.
  if (tr.doc.nodeAt(below)?.type.name !== 'paragraph') tr.insert(below, schema.node('paragraph'));
  tr.setSelection(TextSelection.near(tr.doc.resolve((isInside ? at : below) + 1)));
  editor.view.dispatch(tr.scrollIntoView());
  editor.view.focus();
}

const wrapperOf = ($pos: ResolvedPos, name: RegExp) => {
  for (let depth = $pos.depth; depth > 0; depth--)
    if (name.test($pos.node(depth).type.name)) return depth;
  return undefined;
};
const inItem = ($pos: ResolvedPos) => {
  const depth = wrapperOf(
    $pos,
    /^(listItem|taskItem|callout|fold|blockquote|tableCell|tableHeader)$/,
  );
  return depth && isItem($pos.node(depth)) ? $pos.node(depth).type : undefined;
};

export function kindAt({ selection: { $from } }: Pick<EditorState, 'selection'>): BlockKind {
  const { type, attrs } = $from.parent;
  if (type.name === 'heading') return `h${attrs.level as 1 | 2 | 3}`;
  if (type.name === 'codeBlock') return 'code';
  if (type.name === 'foldTitle') return 'fold';
  if (inItem($from)) {
    const list = $from.node(wrapperOf($from, /List$/)).type.name;
    return list === 'taskList' ? 'boxes' : list === 'orderedList' ? 'numbers' : 'list';
  }
  const around = $from.depth > 1 ? $from.node(-1).type.name : '';
  return around === 'blockquote' ? 'quote' : around === 'callout' ? 'callout' : 'text';
}

/** A cell holds nothing but a line of words, a card has none, and a fold stays whole. */
export function canTurn({ selection: { $from, $to } }: Pick<EditorState, 'selection'>) {
  if (!$from.parent.isTextblock || !$to.parent.isTextblock) return false;
  if (wrapperOf($from, /^table$/) !== undefined || wrapperOf($to, /^table$/) !== undefined)
    return false;
  const [one, other] = [pageDepth($from), pageDepth($to)];
  if (one !== other || $from.start(one) !== $to.start(other)) return false;
  return $from.parent.type.name !== 'foldTitle' || $from.sameParent($to);
}

/** Two lists of one kind that touch are one. */
function joinLists(tr: Transaction) {
  const { $from } = tr.selection;
  const depth = wrapperOf($from, /List$/);
  if (!depth) return;
  const { type } = $from.node(depth);
  for (const at of [$from.after(depth), $from.before(depth)]) {
    const { nodeBefore, nodeAfter } = tr.doc.resolve(at);
    if (nodeBefore?.type === type && nodeAfter?.type === type) tr.join(at);
  }
}

/** The words of a line for a place that takes no marks, breaks or records. */
const wordsOf = (node: Node) =>
  node.textBetween(0, node.content.size, '\n', (leaf) =>
    leaf.type.name === 'hardBreak' ? '\n' : ((leaf.attrs.title as string | undefined) ?? ''),
  );

/** Makes something else of the lines that are chosen, or of the one with the cursor. */
export function turned(state: EditorState, kind: BlockKind): Transaction | undefined {
  if (!canTurn(state)) return undefined;
  const { schema, tr } = state;
  /** Lets commands of ProseMirror work on the same step. */
  const now = () =>
    Object.create(state, {
      doc: { get: () => tr.doc },
      selection: { get: () => tr.selection },
      tr: { get: () => tr },
    }) as typeof state;
  const quiet = () => {};
  const before = kindAt(state);

  // First it becomes a plain line.
  if (tr.selection.$from.parent.type.name === 'foldTitle') {
    if (kind === 'fold') return undefined;
    const { $from, anchor, head } = tr.selection;
    const [at, fold] = [$from.before(-1), $from.node(-1)];
    const [title, ...rest] = fold.children as [Node, ...Node[]];
    const isEmpty = rest.length === 1 && rest[0]!.isTextblock && !rest[0]!.childCount;
    const line = schema.node('paragraph', null, title.content);
    tr.replaceWith(at, at + fold.nodeSize, [line, ...(isEmpty ? [] : rest)]);
    const end = at + line.nodeSize - 1;
    tr.setSelection(
      TextSelection.create(tr.doc, Math.min(anchor - 1, end), Math.min(head - 1, end)),
    );
  }
  for (let turn = 0, type; turn < 20 && (type = inItem(tr.selection.$from)); turn++)
    if (!liftListItem(type)(now(), quiet)) break;
  if (tr.selection.$from.parent.type.name === 'codeBlock' && kind !== 'code') {
    const { $from } = tr.selection;
    const [at, code] = [$from.before(), $from.parent];
    const lines = code.textContent
      .split('\n')
      .map((line) => schema.node('paragraph', null, line ? [schema.text(line)] : []));
    tr.replaceWith(at, at + code.nodeSize, lines);
    const size = lines.reduce((sum, line) => sum + line.nodeSize, 0);
    tr.setSelection(TextSelection.between(tr.doc.resolve(at + 1), tr.doc.resolve(at + size - 1)));
  }
  const { $from, $to } = tr.selection;
  const around = $from.depth > 1 ? $from.node(-1) : undefined;
  const isWrapped = around && /^(blockquote|callout)$/.test(around.type.name);

  if (kind === 'quote' || kind === 'callout') {
    const type = schema.nodes[kind === 'quote' ? 'blockquote' : 'callout']!;
    if (isWrapped) tr.setNodeMarkup($from.before(-1), type);
    else {
      tr.setBlockType($from.pos, $to.pos, schema.nodes.paragraph!);
      const range = tr.selection.$from.blockRange(tr.selection.$to);
      if (range) tr.wrap(range, [{ type }]);
    }
  } else {
    if (isWrapped && (kind === 'text' || kind in lists || kind === 'fold')) {
      const range = $from.blockRange($to);
      const target = range && liftTarget(range);
      if (
        range &&
        target !== null &&
        target !== undefined &&
        before === (around.type.name === 'callout' ? 'callout' : 'quote')
      )
        tr.lift(range, target);
    }
    const { from, to } = tr.selection;
    const heading = /^h(\d)$/.exec(kind);
    if (heading) tr.setBlockType(from, to, schema.nodes.heading!, { level: Number(heading[1]) });
    else if (kind !== 'code') tr.setBlockType(from, to, schema.nodes.paragraph!);
    if (kind in lists) {
      wrapInList(schema.nodes[lists[kind as keyof typeof lists]]!)(now(), quiet);
      joinLists(tr);
    }
    if (kind === 'code' || kind === 'fold') {
      const range = tr.selection.$from.blockRange(tr.selection.$to);
      if (!range) return undefined;
      const chosen = range.parent.children.slice(range.startIndex, range.endIndex);
      if (kind === 'code') {
        const text = chosen.map(wordsOf).join('\n');
        const code = schema.node('codeBlock', null, text ? [schema.text(text)] : []);
        tr.replaceWith(range.start, range.end, code);
        tr.setSelection(TextSelection.create(tr.doc, range.start + 1 + text.length));
      } else {
        const [first, ...rest] = chosen as [Node, ...Node[]];
        const title: Node[] = [];
        first.forEach((part) => {
          title.push(part.type.name === 'hardBreak' ? schema.text(' ') : part);
        });
        const name = schema.node('foldTitle', null, Fragment.from(title));
        const inside = rest.length ? rest : [schema.node('paragraph')];
        const fold = schema.node('fold', { open: true }, [name, ...inside]);
        tr.replaceWith(range.start, range.end, fold);
        tr.setSelection(TextSelection.create(tr.doc, range.start + 1 + name.nodeSize - 1));
      }
    }
  }
  return tr;
}

/** One step to undo. */
export function turnInto(editor: Editor, kind: BlockKind) {
  const tr = turned(editor.state, kind);
  if (tr) editor.view.dispatch(closeHistory(tr).scrollIntoView());
  editor.view.focus();
}

/** What someone chose from the menu while typing. A line with words stays, and the new one comes below. */
export function startBlock(editor: Editor, kind: BlockKind) {
  const { $from } = editor.state.selection;
  if ($from.parent.childCount || $from.parent.type.name === 'foldTitle')
    putBlock(editor, editor.schema.node('paragraph'), true);
  if (kindAt(editor.state) !== kind) turnInto(editor, kind);
}

export function insertLine(editor: Editor) {
  putBlock(editor, editor.schema.node('horizontalRule'));
}

/** Whole lines, for the handle beside them. */
export interface Block {
  pos: number;
  node: Node;
}

export function copyBlock(editor: Editor, { pos, node }: Block) {
  const { tr } = editor.state;
  const at = pos + node.nodeSize;
  tr.insert(at, node);
  tr.setSelection(Selection.near(tr.doc.resolve(at + 1)));
  editor.view.dispatch(closeHistory(tr).scrollIntoView());
}

export function removeBlock(editor: Editor, { pos, node }: Block) {
  const { tr } = editor.state;
  const $pos = tr.doc.resolve(pos);
  // The last line of a list takes the list along.
  let [from, to] = [pos, pos + node.nodeSize];
  for (let depth = $pos.depth; depth > 0 && $pos.node(depth).childCount === 1; depth--)
    [from, to] = [$pos.before(depth), $pos.after(depth)];
  const parent = tr.doc.resolve(from).parent;
  const needsLine = parent.childCount === (parent.type.name === 'fold' ? 2 : 1);
  if (needsLine) tr.replaceWith(from, to, editor.schema.node('paragraph'));
  else tr.delete(from, to);
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(from + 1, tr.doc.content.size)), -1));
  editor.view.dispatch(closeHistory(tr));
}

/** The line with the cursor, or the card that is chosen. */
export function blockAt({ state: { selection } }: Pick<Editor, 'state'>): Block | undefined {
  if (selection instanceof NodeSelection && selection.node.isBlock)
    return { pos: selection.from, node: selection.node };
  const { $from } = selection;
  if (!$from.depth) return undefined;
  const page = pageDepth($from);
  let depth = $from.depth;
  while (depth > page + 1 && !isItem($from.node(depth))) depth--;
  // The title is its fold.
  if ($from.node(depth).type.name === 'foldTitle') depth--;
  return { pos: $from.before(depth), node: $from.node(depth) };
}
