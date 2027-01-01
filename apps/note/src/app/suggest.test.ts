import { EditorState, Selection, type Plugin } from '@tiptap/pm/state';
import { expect, it } from 'vite-plus/test';
import { parse } from '../core/markdown';
import { asking, Suggest } from './suggest';

const plugins = () =>
  Suggest.config.addProseMirrorPlugins!.call({
    options: { onKey: () => false },
  } as never) as Plugin[];
/** Types one letter after the other at the end of a note. `<` takes the last one out. */
function type(text: string, letters: string) {
  const doc = parse(text);
  let state = EditorState.create({ doc, plugins: plugins(), selection: Selection.atEnd(doc) });
  for (const letter of letters) {
    const { tr } = state;
    state = state.apply(
      letter === '<' ? tr.delete(tr.selection.from - 1, tr.selection.from) : tr.insertText(letter),
    );
  }
  const asked = asking.getState(state);
  return asked && asked.sign + asked.q;
}

it.each([
  ['', '/', '/'],
  ['', '/he', '/he'],
  ['Milk', ' /to do', '/to do'],
  ['', '/he<<', '/'],
  ['', '/he<<<', null],
  ['', '、标题', '/标题'],
  ['牛奶', '、面包', null],
  ['and', '/or', null],
  ['', '1/2', null],
  ['', 'a / b', null],
  ['', 'https://a.b', null],
  ['', '@Mia', '@Mia'],
  ['和', '@小明', '@小明'],
  ['mia', '@example.com', null],
  ['# A', ' /', '/'],
  ['```\na\n```', ' /', null],
  ['| a |\n| --- |\n| b |', ' @K', '@K'],
])('%j and then %j asks for %j', (text, letters, asked) => {
  expect(type(text, letters)).toBe(asked);
});
