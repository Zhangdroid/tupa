import { EditorState, TextSelection } from '@tiptap/pm/state';
import { describe, expect, it } from 'vite-plus/test';
import { parse, serialize } from '../core/markdown';
import { kindAt, turned, type BlockKind } from './blocks';

/** The note with the words from the first of them to the last one chosen. */
function open(text: string, first: string, last = first) {
  const doc = parse(text);
  let [from, to] = [0, 0];
  doc.descendants((node, pos) => {
    if (node.isText && node.text!.includes(first)) from ||= pos;
    if (node.isText && node.text!.includes(last)) to = pos + node.nodeSize;
  });
  const state = EditorState.create({ doc });
  return state.apply(
    state.tr.setSelection(TextSelection.create(doc, first === last ? to : from, to)),
  );
}
const turn = (text: string, kind: BlockKind, first: string, last?: string) => {
  const state = open(text, first, last);
  const next = state.apply(turned(state, kind)!);
  next.doc.check();
  return { text: serialize(next.doc), kind: kindAt(next), next };
};

describe('turning a line into something else', () => {
  it.each<[BlockKind, string]>([
    ['h1', '# b'],
    ['h3', '### b'],
    ['list', '- b'],
    ['numbers', '1. b'],
    ['boxes', '- [ ] b'],
    ['quote', '> b'],
    ['callout', '> [!NOTE]\n> b'],
    ['fold', '> [!FOLD]- b'],
    ['code', '```\nb\n```'],
  ])('%s, and back again', (kind, own) => {
    const there = turn('a\n\nb\n\nc', kind, 'b');
    expect(there.text).toBe(`a\n\n${own}\n\nc`);
    expect(there.kind).toBe(kind);
    const back = there.next.apply(turned(there.next, 'text')!);
    expect(serialize(back.doc)).toBe('a\n\nb\n\nc');
  });

  it.each<[string, BlockKind, string, string, string?]>([
    ['- a\n- b\n- c', 'h2', 'b', '- a\n\n## b\n\n- c'],
    ['- a\n- b\n- c', 'boxes', 'b', '- a\n\n- [ ] b\n\n- c'],
    ['- a\n- b\n- c', 'boxes', 'a', '- [ ] a\n- [ ] b\n- [ ] c', 'c'],
    ['- a\n\n- [ ] b\n\n- c', 'list', 'b', '- a\n- b\n- c'],
    ['- a\n  - b', 'text', 'b', '- a\n\nb'],
    ['- a\n  - b', 'text', 'a', 'a\n\n- b'],
    ['a\n\nb\n\nc', 'numbers', 'a', '1. a\n2. b\n3. c', 'c'],
    ['a\n\nb\n\nc', 'fold', 'a', '> [!FOLD]- a\n>\n> b\n>\n> c', 'c'],
    ['a\n\nb', 'code', 'a', '```\na\nb\n```', 'b'],
    ['```\na\nb\n```', 'boxes', 'b', '- [ ] a\n- [ ] b'],
    ['> a\n>\n> b', 'callout', 'a', '> [!NOTE]\n> a\n>\n> b'],
    ['> [!TIP]\n> a', 'quote', 'a', '> a'],
    ['> [!TIP]\n> a', 'h2', 'a', '> [!TIP]\n>\n> ## a'],
    ['> [!TIP]\n>\n> ## a', 'text', 'a', '> [!TIP]\n> a'],
    ['> [!FOLD]- a\n>\n> b', 'h1', 'a', '# a\n\nb'],
    ['> [!FOLD]- a\n>\n> b', 'boxes', 'b', '> [!FOLD]- a\n>\n> - [ ] b'],
    ['## a **b**', 'fold', 'a', '> [!FOLD]- a **b**'],
  ])('%j as %s', (text, kind, first, own, last) => {
    expect(turn(text, kind, first, last).text).toBe(own);
  });

  it('leaves tables and lines on both sides of a fold as they are', () => {
    expect(turned(open('| a |\n| --- |\n| b |', 'b'), 'h1')).toBeUndefined();
    expect(turned(open('a\n\n> [!FOLD]- b\n>\n> c', 'a', 'c'), 'h1')).toBeUndefined();
  });
});
