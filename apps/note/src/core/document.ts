import { getSchema, Node, type Extensions } from '@tiptap/core';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { StarterKit } from '@tiptap/starter-kit';

const what = { type: {}, zoneId: {}, id: {}, title: { default: '' } };
const dataOf = (element: HTMLElement) => ({
  type: element.dataset.type,
  zoneId: element.dataset.zone,
  id: element.dataset.id,
  title: element.textContent,
});

/** A record in a line of its own. */
export const RecordCard = Node.create({
  name: 'card',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes: () => what,
  parseHTML: () => [
    { tag: 'div[data-record]', getAttrs: (element) => dataOf(element as HTMLElement) },
  ],
  renderHTML: ({ node }) => [
    'div',
    {
      'data-record': '',
      'data-type': node.attrs.type,
      'data-zone': node.attrs.zoneId,
      'data-id': node.attrs.id,
    },
    node.attrs.title,
  ],
  renderText: ({ node }) => node.attrs.title,
});

/** A record in the middle of a sentence. */
export const RecordWord = Node.create({
  name: 'word',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => what,
  parseHTML: () => [
    { tag: 'span[data-record]', getAttrs: (element) => dataOf(element as HTMLElement) },
  ],
  renderHTML: ({ node }) => [
    'span',
    {
      'data-record': '',
      'data-type': node.attrs.type,
      'data-zone': node.attrs.zoneId,
      'data-id': node.attrs.id,
    },
    node.attrs.title,
  ],
  renderText: ({ node }) => node.attrs.title,
});

/** Words that stand out from the rest. Other apps have several kinds of it, whose name is kept. */
export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes: () => ({
    sign: {
      default: 'NOTE',
      parseHTML: (element) => element.dataset.callout || 'NOTE',
      renderHTML: ({ sign }) => ({ 'data-callout': sign }),
    },
  }),
  parseHTML: () => [{ tag: 'div[data-callout]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', HTMLAttributes, 0],
});

/** A line that hides what lies below it. */
export const Fold = Node.create({
  name: 'fold',
  group: 'block',
  content: 'foldTitle block+',
  defining: true,
  addAttributes: () => ({
    sign: {
      default: 'FOLD',
      parseHTML: (element) => element.dataset.fold || 'FOLD',
      renderHTML: ({ sign }) => ({ 'data-fold': sign }),
    },
    // Belongs to the screen and not to the note, so it is never written.
    open: { default: false, rendered: false },
  }),
  parseHTML: () => [{ tag: 'div[data-fold]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', HTMLAttributes, 0],
});
export const FoldTitle = Node.create({
  name: 'foldTitle',
  // One line, so no line break.
  content: '(text | word)*',
  defining: true,
  parseHTML: () => [{ tag: 'p[data-fold-title]' }],
  renderHTML: () => ['p', { 'data-fold-title': '' }, 0],
});

/** Markdown knows one line of words in each cell. */
const oneLine = { content: 'paragraph' };
const tables = [
  Table.configure({ renderWrapper: true }),
  TableRow,
  TableHeader.extend(oneLine),
  TableCell.extend(oneLine),
];

/** Everything a note can hold. The screen gives some of them their looks. */
export const extensionsWith = (
  card = RecordCard,
  word = RecordWord,
  callout = Callout,
  fold = Fold,
): Extensions => [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    // Markdown has no sign for it.
    underline: false,
    link: { openOnClick: false, autolink: true, linkOnPaste: true, defaultProtocol: 'https' },
    dropcursor: { width: 3, color: false, class: 'n-drop' },
  }),
  TaskList,
  TaskItem.configure({ nested: true }),
  ...tables,
  callout,
  fold,
  FoldTitle,
  card,
  word,
];

export const schema = getSchema(extensionsWith());
