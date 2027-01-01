import { describe, expect, it } from 'vite-plus/test';
import { schema } from './document';
import { parse, serialize } from './markdown';
import { addressOf, refsIn } from './refs';

const [zoneId, id] = [
  '01890000-0000-7000-8000-000000000001',
  '01890000-0000-7000-8000-000000000002',
];
const trip = addressOf({ type: 'tupa.trip', zoneId, id });

describe('a note in Markdown', () => {
  it.each([
    ['plain words', 'Milk and bread'],
    ['two paragraphs', 'One\n\nTwo'],
    ['lines of a poem', 'One\nTwo\nThree'],
    ['headings', '# One\n\n## Two\n\n### Three'],
    ['a list', '- One\n- Two\n  - Three'],
    ['numbers', '1. One\n2. Two'],
    ['a later number', '3. One\n4. Two'],
    ['boxes', '- [ ] Socks\n- [x] Passport\n  - [ ] A copy of it'],
    ['an empty box', '- [ ] \n- [x] Passport'],
    ['points and boxes', '- One\n\n- [ ] Two'],
    ['marks', '**strong** and *soft* and ~~gone~~ and `code`'],
    ['a quote', '> Said\n>\n> and done'],
    ['a callout', '> [!NOTE]\n> Bring **cash**\n>\n> - and a map'],
    ['a callout with a list', '> [!TIP]\n>\n> - One\n> - Two'],
    ['an empty callout', '> [!NOTE]'],
    ['a fold', '> [!FOLD]- Day *one*\n>\n> Arrive\n>\n> - [ ] Tickets'],
    ['a fold of another app', '> [!INFO]- More\n>\n> Words'],
    ['an empty fold', '> [!FOLD]-'],
    ['a fold with a title only', '> [!FOLD]- Later'],
    ['a fold in a fold', '> [!FOLD]- A\n>\n> > [!FOLD]- B\n> >\n> > C'],
    ['a trip in a fold', `> [!FOLD]- A\n>\n> [Kyoto](${trip})`],
    ['a trip as the name of a fold', `> [!FOLD]- [Kyoto](${trip})\n>\n> Words`],
    ['code', '```js\nconst a = 1;\n\nlet b;\n```'],
    ['a line', 'One\n\n---\n\nTwo'],
    ['links', 'See [the site](https://example.com/a_b) or https://example.com/c_d now'],
    ['a table', '| Day | Costs |\n| --- | ---: |\n| Monday | **12** |\n|  | a \\| b |'],
    ['two lines in a cell', '| A |\n| --- |\n| one<br>two |'],
    ['words around a table', 'Before\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\nAfter'],
    ['a trip in a table', `| Trip |\n| --- |\n| [Kyoto](${trip}) |`],
    ['a trip as a card', `Before\n\n[Kyoto](${trip})\n\nAfter`],
    ['a trip as a word', `We go to [Kyoto](${trip}) soon`],
    ['a trip in a box', `- [ ] Print [Kyoto](${trip})`],
    ['Chinese', '带上 **护照** 和伞\n\n- [ ] 换日元'],
  ])('keeps %s', (_, text) => {
    expect(serialize(parse(text))).toBe(text.trimEnd());
    expect(parse(serialize(parse(text))).toJSON()).toEqual(parse(text).toJSON());
  });

  it.each([
    'Costs 3 * 4 and 5 * 6',
    'snake_case_name and #hash',
    '1. not a list',
    'a\n- b\n1) c\n===\n---\n# d\n> e',
    'It is\n-5 today',
    '[ ] no box',
    '<b>not bold</b>',
    '![photo](a.png)',
    'a | b\n--|--\n1 | 2',
    'a | b\n| :-- | --: |\n1 | 2',
    'a | b <br> \\| c',
    'line\\',
    '&amp; and &#38;',
    '<mia@example.com>',
    '`',
    '[!NOTE]\nwords',
  ])('changes nothing about %j as words', (text) => {
    const paragraph = schema.node(
      'paragraph',
      null,
      text
        .split('\n')
        .flatMap((line, at) => [...(at ? [schema.node('hardBreak')] : []), schema.text(line)]),
    );
    const doc = schema.node('doc', null, [paragraph]);
    expect(parse(serialize(doc)).toJSON()).toEqual(doc.toJSON());
  });

  it('reads what another app wrote without losing a word', () => {
    const text = 'Title\n=====\n\n* one\n* two\n\n|a|b|\n|-|-|\n|1|2|\n\n![x](https://e.com/p.png)';
    const kept = parse(text).textContent;
    for (const word of ['Title', 'one', 'two', 'ab12', 'x']) expect(kept).toContain(word);
  });

  it.each([
    ['> [!note]- Title\n> a\n> b', '> [!NOTE]- Title\n>\n> a\n> b'],
    ['> [!FOLD]+ Title\n> - a', '> [!FOLD]- Title\n>\n> - a'],
    ['> [!Warning]\n>\n> a', '> [!WARNING]\n> a'],
    // Obsidian allows a title there, which GitHub does not know.
    ['> [!tip] Title\n> a', '> [!TIP]\n> Title\n> a'],
    // Someone wrote these signs as words.
    ['> \\[!NOTE\\]\n> a', '> \\[!NOTE\\]\n> a'],
  ])('reads %j', (text, own) => expect(serialize(parse(text))).toBe(own));

  it('tells a card from a word by its place', () => {
    const kinds = (text: string) => {
      const found: string[] = [];
      parse(text).descendants(({ type }) => {
        if (type.name === 'card' || type.name === 'word') found.push(type.name);
      });
      return found;
    };
    expect(kinds(`[Kyoto](${trip})`)).toEqual(['card']);
    expect(kinds(`- [Kyoto](${trip})`)).toEqual(['word']);
    expect(kinds(`> [Kyoto](${trip})`)).toEqual(['card']);
    expect(kinds(`- a\n\n  > [Kyoto](${trip})`)).toEqual(['word']);
    expect(kinds(`> [!NOTE]\n> [Kyoto](${trip})`)).toEqual(['card']);
    expect(kinds(`> [!NOTE]\n>\n> - [Kyoto](${trip})`)).toEqual(['word']);
    expect(kinds(`[Kyoto](${trip}) and more`)).toEqual(['word']);
  });

  it('keeps a name with signs in it', () => {
    const attrs = { type: 'tupa.trip', zoneId, id, title: 'Rome [draft] *2*' };
    const doc = schema.node('doc', null, [schema.node('card', attrs)]);
    expect(parse(serialize(doc)).toJSON()).toEqual(doc.toJSON());
    expect(refsIn(serialize(doc))).toEqual([{ type: 'tupa.trip', zoneId, id }]);
  });

  it('keeps strong words between Chinese ones', () => {
    // Markdown needs a space there, or the stars would stay stars in every app.
    expect(parse(serialize(parse('他说 **“重要”** 的事'))).toJSON()).toEqual(
      parse('他说 **“重要”** 的事').toJSON(),
    );
  });

  /** Random notes, written and read again. A space may join a strong word, and never a second one. */
  it('writes any note so that it reads the same', () => {
    let seed = 7;
    const next = (count: number) => (seed = (seed * 48271) % 2147483647) % count;
    const words = [
      'a',
      '*',
      '_x_',
      '- ',
      '# ',
      '1. ',
      '[ ] ',
      '`',
      '~~',
      '>',
      '\\',
      '&amp;',
      'b c',
    ];
    const line = () =>
      Array.from({ length: 1 + next(4) }, () => words[next(words.length)]).join('') + 'z';
    const inline = () => {
      const parts = Array.from({ length: 1 + next(3) }, () => {
        const kind = next(6);
        if (kind === 0) return schema.text(line(), [schema.mark('bold')]);
        if (kind === 1) return schema.node('hardBreak');
        if (kind === 2) return schema.node('word', { type: 'tupa.trip', zoneId, id, title: 'K' });
        return schema.text(line());
      });
      return [schema.text('a'), ...parts, schema.text('z')];
    };
    const paragraph = () => schema.node('paragraph', null, inline());
    const block = (): ReturnType<typeof paragraph> => {
      const kind = next(5);
      if (kind === 0) return schema.node('heading', { level: 2 }, schema.text(line()));
      if (kind === 1)
        return schema.node('taskList', null, [
          schema.node('taskItem', { checked: next(2) === 1 }, [paragraph()]),
          schema.node('taskItem', { checked: false }, [paragraph()]),
        ]);
      if (kind === 2)
        return schema.node('bulletList', null, [schema.node('listItem', null, [paragraph()])]);
      return paragraph();
    };
    for (let round = 0; round < 400; round++) {
      const doc = schema.node('doc', null, [paragraph(), block(), paragraph()]);
      const text = serialize(doc);
      const again = parse(text);
      expect(again.textContent.replaceAll(' ', ''), text).toBe(doc.textContent.replaceAll(' ', ''));
      expect(serialize(again)).toBe(text);
      if (!text.includes('**')) expect(again.toJSON(), text).toEqual(doc.toJSON());
    }
  });
});
