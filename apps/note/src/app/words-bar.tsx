import { useTranslations } from '@tupa/app-web/i18n';
import { Icon } from '@tupa/controls';
import { getMarkRange } from '@tiptap/core';
import { TextSelection, type EditorState } from '@tiptap/pm/state';
import { useEditorState, type Editor } from '@tiptap/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { canTurn } from './blocks';
import { KindPicker } from './kind-picker';

const wide = '(hover: hover) and (min-width: 820px)';
/** There is room above the words for it, and no menu of a phone in the way. */
function useFloats() {
  const [floats, setFloats] = useState(() => matchMedia(wide).matches);
  useEffect(() => {
    const query = matchMedia(wide);
    const read = () => setFloats(query.matches);
    query.addEventListener('change', read);
    return () => query.removeEventListener('change', read);
  }, []);
  return floats;
}

/** The link under the cursor, with all of its words. */
function linkAt({ selection: { $from, from, to } }: EditorState) {
  const type = $from.doc.type.schema.marks.link!;
  const range = getMarkRange($from, type) ?? undefined;
  if (!range || to > range.to) return undefined;
  const mark = $from.doc.nodeAt(Math.max(range.from, from === range.to ? from - 1 : from))?.marks;
  const href = mark?.find((one) => one.type === type)?.attrs.href as string | undefined;
  return href ? { ...range, href } : undefined;
}

/** What people type, as an address. Nothing that could run on the page. */
export function addressFrom(text: string) {
  const words = text.trim();
  if (!words || /\s/.test(words)) return undefined;
  if (/^[\w.+-]+@[\w-]+\.[\w.-]+$/.test(words)) return `mailto:${words}`;
  const full =
    /^[a-z][a-z\d+.-]*:/i.test(words) && !/^[\w.-]+:\d/.test(words) ? words : `https://${words}`;
  try {
    const { protocol, href, hostname } = new URL(full);
    if (/^(mailto|tel):$/.test(protocol)) return href;
    return /^https?:$/.test(protocol) && (hostname.includes('.') || hostname === 'localhost')
      ? full
      : undefined;
  } catch {
    return undefined;
  }
}

/** Without what everybody knows. */
const short = (href: string) =>
  href.replace(/^(https?:\/\/(www\.)?|mailto:|tel:)/, '').replace(/\/$/, '');

/** The address to change, without a beginning only where it comes back by itself. */
export function editable(href: string) {
  const words = href.replace(/^(https:\/\/|mailto:)/, '');
  return addressFrom(words) === href ? words : href;
}

const marks = [
  ['bold', <b key="b">B</b>],
  ['italic', <em key="i">I</em>],
  ['strike', <s key="s">S</s>],
  ['code', <code key="c">&lt;/&gt;</code>],
] as const;

/** What can be done with the words that are chosen, or with the link under the cursor. */
export function WordsBar({ editor, isBusy }: { editor: Editor; isBusy: boolean }) {
  const t = useTranslations('tools');
  const say = useTranslations('link');
  const floats = useFloats();
  const box = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<{ from: number; to: number; text: string; bad?: boolean }>();
  const [isPressed, setPressed] = useState(false);
  const on = useEditorState({
    editor,
    selector: ({ editor }) => {
      const { selection } = editor.state;
      const isText = selection instanceof TextSelection && !editor.isActive('codeBlock');
      return {
        ...{ from: selection.from, to: selection.to },
        words: isText && !selection.empty && editor.isFocused,
        link: isText && editor.isFocused ? linkAt(editor.state) : undefined,
        bold: editor.isActive('bold'),
        italic: editor.isActive('italic'),
        strike: editor.isActive('strike'),
        code: editor.isActive('code'),
        turns: canTurn(editor.state),
      };
    },
  });
  useEffect(() => {
    // While the mouse still chooses, nothing comes in its way.
    const down = ({ target, pointerType }: PointerEvent) =>
      setPressed(pointerType === 'mouse' && editor.view.dom.contains(target as Node));
    const up = () => setPressed(false);
    addEventListener('pointerdown', down);
    addEventListener('pointerup', up);
    addEventListener('dragend', up);
    return () => {
      removeEventListener('pointerdown', down);
      removeEventListener('pointerup', up);
      removeEventListener('dragend', up);
    };
  }, [editor]);

  const isLink = !on.words && Boolean(on.link);
  const isOpen = !isBusy && (Boolean(draft) || ((on.words || isLink) && !isPressed));
  const range = draft ?? (isLink ? on.link! : on);
  useLayoutEffect(() => {
    const bar = box.current;
    if (!isOpen || !bar || !floats) return;
    const place = () => {
      const size = editor.state.doc.content.size;
      const [start, end] = [
        editor.view.coordsAtPos(Math.min(range.from, size), 1),
        editor.view.coordsAtPos(Math.min(range.to, size), -1),
      ];
      const isOneLine = Math.abs(start.top - end.top) < 4;
      const middle = isOneLine ? (start.left + end.right) / 2 : start.left + 60;
      const { offsetWidth: width, offsetHeight: height } = bar;
      const above = start.top - height - 10;
      // The bar of the page is 60 high. Below the words there is always room.
      const top = above > 66 ? above : Math.min(end.bottom + 10, innerHeight - height - 100);
      bar.style.left = `${Math.max(12, Math.min(middle - width / 2, innerWidth - width - 12))}px`;
      bar.style.top = `${top}px`;
    };
    place();
    addEventListener('scroll', place, { passive: true });
    addEventListener('resize', place);
    return () => {
      removeEventListener('scroll', place);
      removeEventListener('resize', place);
    };
  });

  if (!isOpen) return null;
  const change = ({ from, to }: { from: number; to: number }, href?: string) => {
    const { tr, schema } = editor.state;
    const type = schema.marks.link!;
    tr.removeMark(from, to, type);
    if (href) tr.addMark(from, to, type.create({ href }));
    tr.setSelection(TextSelection.create(tr.doc, to)).setStoredMarks([]);
    editor.view.dispatch(tr);
    setDraft(undefined);
    editor.view.focus();
  };
  const keep = () => {
    if (!draft) return;
    const href = addressFrom(draft.text);
    if (href || !draft.text.trim()) change(draft, href);
    else setDraft({ ...draft, bad: true });
  };
  return (
    <div
      ref={box}
      className="n-strip"
      role="toolbar"
      aria-label={isLink ? say('name') : t('words')}
      data-floats={floats ? '' : undefined}
      onMouseDown={(event) => {
        // The field takes the cursor, everything else leaves it in the words.
        if (event.target instanceof HTMLInputElement) event.stopPropagation();
      }}
    >
      {draft ? (
        <span key="address">
          <input
            autoFocus
            type="text"
            inputMode="url"
            enterKeyHint="done"
            autoCapitalize="off"
            autoComplete="off"
            spellCheck={false}
            aria-label={say('address')}
            aria-invalid={draft.bad}
            placeholder={say('address')}
            value={draft.text}
            onChange={(event) => setDraft({ ...draft, text: event.target.value, bad: false })}
            onBlur={(event) => {
              if (!box.current?.contains(event.relatedTarget)) setDraft(undefined);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                keep();
              }
              if (event.key === 'Escape') {
                event.preventDefault();
                setDraft(undefined);
                editor.view.focus();
              }
            }}
          />
          <button type="button" aria-label={say('set')} onClick={keep}>
            <Icon name="check" />
          </button>
        </span>
      ) : isLink ? (
        <span key="link">
          <a className="n-word" href={on.link!.href} target="_blank" rel="noopener noreferrer">
            <span>{short(on.link!.href)}</span>
          </a>
          <button
            type="button"
            aria-label={say('change')}
            onClick={() => setDraft({ ...on.link!, text: editable(on.link!.href) })}
          >
            <Icon name="edit" />
          </button>
          <button type="button" aria-label={say('remove')} onClick={() => change(on.link!)}>
            <Icon name="close" />
          </button>
        </span>
      ) : (
        <span key="words">
          {on.turns && floats && (
            <KindPicker editor={editor} className="n-word n-kind">
              {(kind) => (
                <>
                  <KindName kind={kind} />
                  <Icon name="down" />
                </>
              )}
            </KindPicker>
          )}
          {marks
            .filter(([mark]) => floats || mark !== 'bold')
            .map(([mark, sign]) => (
              <button
                key={mark}
                type="button"
                aria-label={t(mark)}
                aria-pressed={on[mark]}
                onClick={() => editor.chain().focus().toggleMark(mark).run()}
              >
                {sign}
              </button>
            ))}
          <button
            type="button"
            className="n-word"
            aria-pressed={Boolean(on.link)}
            onClick={() => {
              const link = on.link ?? { from: on.from, to: on.to, href: '' };
              setDraft({ from: link.from, to: link.to, text: editable(link.href) });
            }}
          >
            {say('name')}
          </button>
        </span>
      )}
    </div>
  );
}

function KindName({ kind }: { kind: Parameters<ReturnType<typeof useTranslations<'slash'>>>[0] }) {
  const t = useTranslations('slash');
  return <span>{t(kind)}</span>;
}
