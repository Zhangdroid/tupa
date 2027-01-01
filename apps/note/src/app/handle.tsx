import { useTranslations } from '@tupa/app-web/i18n';
import { Icon, Popup, type IconName } from '@tupa/controls';
import type { Node } from '@tiptap/pm/model';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import type { Editor } from '@tiptap/react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { copyBlock, isItem, removeBlock, type Block } from './blocks';
import { rowsOf } from './glide';
import { KindList } from './kind-picker';
import { canMove, moveLine } from './lines';

interface Found extends Block {
  dom: HTMLElement;
}
/** The part of this one at this height. */
function partAt(view: EditorView, parent: Node, start: number, y: number): Found | undefined {
  const places: Block[] = [];
  parent.forEach((node, offset) => places.push({ node, pos: start + offset }));
  const domOf = ({ pos }: Block) => view.nodeDOM(pos) as HTMLElement | null;
  // The lines stand below each other, so a long note needs only a few looks.
  let [low, high] = [0, places.length - 1];
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((domOf(places[middle]!)?.getBoundingClientRect().bottom ?? 0) < y) low = middle + 1;
    else high = middle;
  }
  const found = places[low];
  const dom = found && domOf(found);
  if (!dom?.getBoundingClientRect) return undefined;
  const { top, bottom } = dom.getBoundingClientRect();
  return y < top - 14 || y > bottom + 14 ? undefined : { ...found!, dom };
}

const isList = ({ type }: Node) => /List$/.test(type.name);
/** The line of the note at this height: a line of a list, one inside a fold, or a whole part. */
function lineAt(view: EditorView, y: number) {
  let line = partAt(view, view.state.doc, 0, y);
  while (line) {
    const { node, pos } = line;
    const isOpenFold = node.type.name === 'fold' && node.attrs.open;
    if (!isList(node) && !isItem(node) && !isOpenFold) break;
    const inside = partAt(view, node, pos + 1, y);
    // The words of a line in a list are the line, and so is the title of a fold.
    if (!inside || inside.node.type.name === 'foldTitle') break;
    if (isItem(node) && !isList(inside.node)) break;
    line = inside;
  }
  return line;
}

/** The height of its first line, beside which the handle stands. */
function middleOf({ dom, node }: Found) {
  const { top, height } = dom.getBoundingClientRect();
  const first = node.isTextblock ? dom : dom.querySelector<HTMLElement>('p, h1, h2, h3, pre');
  if (node.isAtom || !first || node.type.name === 'table') return top + Math.min(height / 2, 30);
  const style = getComputedStyle(first);
  return (
    first.getBoundingClientRect().top +
    parseFloat(style.paddingTop) +
    (parseFloat(style.lineHeight) || 27) / 2
  );
}

/** Beside the line under the mouse: drag it elsewhere, or press it for everything that can be done with it. */
export function Handle({ editor, page }: { editor: Editor; page: RefObject<HTMLElement | null> }) {
  const t = useTranslations();
  const [found, setFound] = useState<Found>();
  const [isOpen, setOpen] = useState(false);
  const [turns, setTurns] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const isBusy = useRef(false);
  isBusy.current = isOpen;

  useEffect(() => {
    const area = page.current?.closest<HTMLElement>('.n-page');
    if (!area || !matchMedia('(hover: hover) and (min-width: 820px)').matches) return;
    let frame = 0;
    let last: PointerEvent | undefined;
    const look = () => {
      frame = 0;
      if (!last || isBusy.current || editor.isDestroyed) return;
      const box = editor.view.dom.getBoundingClientRect();
      const isNear = last.clientX > box.left - 70 && last.clientX < box.right + 20;
      const next = isNear ? lineAt(editor.view, last.clientY) : undefined;
      setFound((old) => (old?.pos === next?.pos && old?.node === next?.node ? old : next));
    };
    const ask = () => (frame ||= requestAnimationFrame(look));
    const move = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || event.buttons) return;
      last = event;
      ask();
    };
    const leave = () => {
      last = undefined;
      if (!isBusy.current) setFound(undefined);
    };
    area.addEventListener('pointermove', move);
    area.addEventListener('pointerleave', leave);
    addEventListener('scroll', ask, { passive: true });
    editor.on('update', ask);
    return () => {
      cancelAnimationFrame(frame);
      area.removeEventListener('pointermove', move);
      area.removeEventListener('pointerleave', leave);
      removeEventListener('scroll', ask);
      editor.off('update', ask);
    };
  }, [editor, page]);

  // The line may have changed since it was found.
  const now = (() => {
    if (!found || editor.state.doc.nodeAt(found.pos) !== found.node) return undefined;
    // The editor may have drawn it again.
    const dom = editor.view.nodeDOM(found.pos) as HTMLElement | null;
    return dom ? { ...found, dom } : undefined;
  })();
  const place = (() => {
    if (!now) return undefined;
    const box = page.current!.getBoundingClientRect();
    return {
      top: middleOf(now) - box.top,
      left: editor.view.dom.getBoundingClientRect().left - box.left,
    };
  })();
  const close = () => setOpen(false);
  const choose = () => {
    if (!now) return;
    const { tr } = editor.state;
    editor.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, now.pos)));
  };
  /** Puts the cursor into the line that is chosen, to write on. */
  const enter = () => {
    const { tr, selection } = editor.state;
    if (selection instanceof NodeSelection && !selection.node.isAtom)
      editor.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(selection.from + 1))));
    editor.view.focus();
  };
  const act = (run: (block: Block) => void) => () => {
    close();
    if (!now) return;
    const settle = rowsOf(editor);
    run(now);
    editor.view.focus();
    settle();
  };
  const move = (by: -1 | 1) => () => {
    close();
    moveLine(editor, by);
    enter();
  };
  const canTurnIt = now && !now.node.isAtom && now.node.type.name !== 'table';
  const lines: { key: string; name: string; icon: IconName; run: () => void; off?: boolean }[] = [
    {
      key: 'copy',
      name: t('block.copy'),
      icon: 'plus',
      run: act((block) => copyBlock(editor, block)),
    },
    {
      ...{ key: 'up', name: t('tools.move.up'), icon: 'arrow-up' },
      off: !canMove(editor, -1),
      run: move(-1),
    },
    {
      ...{ key: 'down', name: t('tools.move.down'), icon: 'arrow-up' },
      off: !canMove(editor, 1),
      run: move(1),
    },
    {
      ...{ key: 'remove', name: t('common.delete'), icon: 'trash' },
      run: act((block) => removeBlock(editor, block)),
    },
  ];
  return (
    <>
      <button
        ref={button}
        type="button"
        className="n-handle"
        aria-label={t('block.options')}
        aria-expanded={isOpen}
        draggable
        hidden={!place}
        style={place}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={() => {
          if (!isOpen) choose();
          setTurns(false);
          setOpen(!isOpen);
        }}
        onDragStart={(event) => {
          if (!now) return;
          choose();
          const { view } = editor;
          const { selection } = view.state;
          const slice = selection.content();
          const { dom, text } = view.serializeForClipboard(slice);
          event.dataTransfer.clearData();
          event.dataTransfer.setData('text/html', dom.innerHTML);
          event.dataTransfer.setData('text/plain', text);
          event.dataTransfer.effectAllowed = 'copyMove';
          event.dataTransfer.setDragImage(now.dom, 0, 12);
          // As if the line itself were dragged, so the editor moves it instead of copying it.
          view.dragging = Object.assign({ slice, move: true }, { node: selection });
        }}
        onDragEnd={() => {
          editor.view.dragging = null;
          // The line that was put down is chosen. Only the cursor stays in it.
          const { tr, selection } = editor.state;
          const isCard = selection instanceof NodeSelection && selection.node.isAtom;
          if (!isCard) editor.view.dispatch(tr.setSelection(TextSelection.near(selection.$to, -1)));
          setFound(undefined);
        }}
      >
        <Icon name="handle" />
      </button>
      <Popup
        open={isOpen}
        onClose={close}
        anchor={button}
        minWidth={240}
        maxHeight={400}
        role="group"
        aria-label={t('block.options')}
        onMouseDown={(event) => event.preventDefault()}
      >
        {turns ? (
          <KindList editor={editor} onDone={close} />
        ) : (
          <>
            {canTurnIt && (
              <button type="button" className="t-option" onClick={() => (enter(), setTurns(true))}>
                <span className="n-sign">
                  <Icon name="edit" />
                </span>
                <span>
                  <b>{t('block.turn')}</b>
                </span>
                <Icon name="right" />
              </button>
            )}
            {lines.map(({ key, name, icon, run, off }) => (
              <button key={key} type="button" className="t-option" disabled={off} onClick={run}>
                <span className="n-sign" data-key={key}>
                  <Icon name={icon} />
                </span>
                <span>
                  <b>{name}</b>
                </span>
              </button>
            ))}
          </>
        )}
      </Popup>
    </>
  );
}
