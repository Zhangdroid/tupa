import { useTranslations } from '@tupa/app-web/i18n';
import { Icon, Popup, type IconName } from '@tupa/controls';
import { useEditorState, type Editor } from '@tiptap/react';
import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { folded } from '../core/search';
import type { Thing } from '../core/things';
import { insertLine, kinds, startBlock } from './blocks';
import { byNearness, Small, useFound } from './found';
import { Sign } from './signs';
import { asking } from './suggest';
import { useWords } from './words';

/** What only the page can do with the note. */
export interface Makes {
  photo: () => void;
  table: () => void;
  everything: () => void;
  /** Opens a new note, or only names one. */
  note: (title?: string) => void;
  put: (thing: Thing) => void;
}

/** Also found by these, whatever the language: English, the signs of Markdown, and Chinese as it is typed. */
const also: Record<string, string> = {
  text: 'text plain paragraph zhengwen wenben zw wb',
  h1: 'large heading1 h1 title # biaoti dabiaoti bt dbt',
  h2: 'heading2 h2 subtitle ## biaoti zhongbiaoti bt zbt',
  h3: 'small heading3 h3 ### biaoti xiaobiaoti bt xbt',
  list: 'bullet list ul - liebiao lb',
  numbers: 'numbered ordered list ol 1. bianhao liebiao bh lb',
  boxes: 'todo tick task checkbox checklist [] daiban qingdan db qd',
  fold: 'fold toggle collapse details zhedie zd',
  quote: 'quote blockquote > yinyong yy',
  callout: 'callout note tip info tishi ts',
  line: 'divider line rule hr --- fengexian fgx',
  code: 'code ``` daima dm',
  table: 'table grid biaoge bg',
  photo: 'photo image picture camera zhaopian tupian zp tp',
  thing: 'something tupa record link mention embed dongxi dx',
  note: 'new note page inside subpage xinjian biji xj bj',
  today: 'today date now jintian riqi jt rq',
  tomorrow: 'tomorrow date mingtian riqi mt rq',
};
/** Pinyin on its way holds spaces and apostrophes. */
const tight = (words: string) => folded(words).replace(/[\s'’]/g, '');

/** How well the words fit. Nothing when they don't. */
function fit(q: string, title: string, id: string) {
  if (!q) return 1;
  const name = tight(title);
  if (name.startsWith(q)) return 3;
  const others = also[id]?.split(' ') ?? [];
  if (others.includes(q)) return 2.5;
  if (others.some((word) => word.startsWith(q))) return 2;
  return folded(title)
    .split(/[\s-]+/)
    .some((word) => word.startsWith(q)) || name.includes(q)
    ? 1
    : 0;
}

interface Item {
  id: string;
  title: string;
  detail?: string | undefined;
  sign: ReactNode;
  run: () => void;
}

/** So many records below the blocks. The sheet has all of them. */
const most = 6;

/** The list at the cursor behind a `/` or an `@`, which gets shorter with each letter. */
export function SuggestMenu({
  editor,
  makes,
  onKey,
  without,
}: {
  editor: Editor;
  makes: Makes;
  /** The keys go to the list first. */
  onKey: RefObject<(event: KeyboardEvent) => boolean>;
  without: string | undefined;
}) {
  const asked = useEditorState({
    editor,
    selector: ({ editor }) => asking.getState(editor.state) ?? null,
  });
  const t = useTranslations('slash');
  const common = useTranslations('common');
  const words = useWords();
  const id = useId();
  const q = tight(asked?.q ?? '');
  const { found } = useFound(asked?.q ?? '', without, true);
  const isLine = asked && isOpenLine(editor);

  const items = useMemo((): Item[] => {
    if (!asked) return [];
    const icon = (name: IconName) => <Icon name={name} />;
    const day = (key: 'today' | 'tomorrow', ahead: number) => ({
      ...{ id: key, title: common(key), detail: words.date(ahead), sign: icon('calendar') },
      run: () => editor.commands.insertContent(`${words.date(ahead)} `),
    });
    const blocks: Item[] =
      asked.sign === '@' || !isLine
        ? []
        : [
            ...kinds.map((kind) => ({
              ...{ id: kind, title: t(kind), sign: <Sign kind={kind} /> },
              run: () => startBlock(editor, kind),
            })),
            {
              ...{ id: 'line', title: t('line'), sign: <Sign kind="line" /> },
              run: () => insertLine(editor),
            },
            { id: 'table', title: t('table'), sign: icon('table'), run: makes.table },
          ];
    const more: Item[] = [
      ...(asked.sign === '@' || !isLine
        ? []
        : [
            { id: 'photo', title: t('photo'), sign: icon('camera'), run: makes.photo },
            { id: 'thing', title: t('thing'), sign: icon('search'), run: makes.everything },
            { id: 'note', title: t('note'), sign: icon('notebook'), run: () => makes.note() },
          ]),
      day('today', 0),
      day('tomorrow', 1),
    ];
    const own = [...blocks, ...more]
      .map((item) => ({ item, fit: fit(q, item.title, item.id) }))
      .filter(({ fit }) => fit)
      // Without words each stands at its usual place.
      .sort((a, b) => b.fit - a.fit)
      .map(({ item }) => item);
    // Before a word is typed only the at sign shows what is kept.
    const near = q
      ? found
          // Behind a slash people mean a kind of line, so “photo” does not list every photo.
          .filter(({ title }) => asked.sign === '@' || tight(title).includes(q))
          .slice(0, most)
      : asked.sign === '@'
        ? nearest(found)
        : [];
    const things = near.map((thing) => ({
      id: thing.id,
      title: words.name(thing),
      detail: [words.kind(thing), ...words.facts(thing)].join(' · '),
      sign: <Small thing={thing} />,
      run: () => makes.put(thing),
    }));
    const name = asked.q.trim();
    // Whoever writes on has not meant a name.
    const isName = name && !(/\s/.test(name) && !things.length);
    const last: Item[] =
      asked.sign !== '@'
        ? []
        : !name
          ? [{ id: 'thing', title: t('everything'), sign: icon('search'), run: makes.everything }]
          : isName
            ? [
                {
                  ...{ id: 'make', title: t('make', { q: name }), sign: icon('notebook') },
                  run: () => makes.note(name),
                },
              ]
            : [];
    return asked.sign === '@' ? [...things, ...own, ...last] : [...own, ...things];
  }, [asked, isLine, q, found, words, t, common, editor, makes]);

  const [active, setActive] = useState(0);
  const seen = useRef('');
  const first = items[0]?.id === 'make' ? -1 : 0;
  if (seen.current !== (asked ? asked.sign + asked.q : '')) {
    seen.current = asked ? asked.sign + asked.q : '';
    setActive(first);
  }
  const at = Math.min(active, items.length - 1);
  const isOpen = Boolean(asked) && items.length > 0;
  const close = () => editor.view.dispatch(editor.state.tr.setMeta(asking, null));
  const pick = (item: Item) => {
    const now = asking.getState(editor.state);
    if (!now) return;
    editor.view.dispatch(editor.state.tr.delete(now.from, now.to).setMeta(asking, null));
    item.run();
  };
  useLayoutEffect(() => {
    onKey.current = (event) => {
      if (!isOpen || event.metaKey || event.ctrlKey || event.altKey) return false;
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (step) {
        const next = (Math.max(at, step > 0 ? -1 : 0) + step + items.length) % items.length;
        setActive(next);
        document.getElementById(`${id}${next}`)?.scrollIntoView({ block: 'nearest' });
        return true;
      }
      const item = items[at];
      if (!item || !(event.key === 'Enter' || (event.key === 'Tab' && !event.shiftKey)))
        return false;
      pick(item);
      return true;
    };
    // A screen reader stays in the words and hears the line that is chosen.
    const { dom } = editor.view;
    const names = { 'aria-controls': `${id}list`, 'aria-activedescendant': `${id}${at}` };
    for (const [name, value] of Object.entries(names))
      if (isOpen && at >= 0) dom.setAttribute(name, value);
      else dom.removeAttribute(name);
  });

  /** Where the sign stands. */
  const place = useRef(0);
  if (asked) place.current = asked.from;
  const anchor = useRef<HTMLElement>(null);
  anchor.current ??= {
    getBoundingClientRect() {
      const { view, state } = editor;
      const { left, top, bottom } = view.coordsAtPos(
        Math.min(place.current, state.doc.content.size),
      );
      return new DOMRect(left, top, 0, bottom - top);
    },
    contains: () => false,
  } as unknown as HTMLElement;

  return (
    <Popup
      open={isOpen}
      onClose={close}
      anchor={anchor}
      minWidth={320}
      maxHeight={336}
      className="n-suggest"
      onMouseDown={(event) => event.preventDefault()}
    >
      <div id={`${id}list`} role="listbox" className="t-options" aria-label={t('label')}>
        {items.map((item, index) => (
          <div
            key={item.id}
            id={`${id}${index}`}
            role="option"
            className="t-option"
            aria-selected={index === at}
            onPointerMove={(event) => {
              if (event.pointerType === 'mouse' && index !== at) setActive(index);
            }}
            onClick={() => pick(item)}
          >
            <Pictured>{item.sign}</Pictured>
            <span>
              <b>{item.title}</b>
              {item.detail && <small>{item.detail}</small>}
            </span>
          </div>
        ))}
      </div>
    </Popup>
  );
}

function Pictured({ children }: { children: ReactNode }) {
  return <span className="n-sign">{children}</span>;
}

/** A cell and the name of a fold hold a line of words, and no blocks. */
function isOpenLine({ state }: Editor) {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--)
    if (/^(table|foldTitle)$/.test($from.node(depth).type.name)) return false;
  return true;
}

/** What someone most likely means: the trips that are near, then the last notes, people and books. */
function nearest(found: readonly Thing[]) {
  const of = (kind: Thing['kind'], count: number) => {
    const some = found.filter((thing) => thing.kind === kind && thing.title);
    return (kind === 'trip' ? byNearness(some) : some).slice(0, count);
  };
  return [...of('trip', 2), ...of('note', 2), ...of('person', 2), ...of('book', 1)];
}
