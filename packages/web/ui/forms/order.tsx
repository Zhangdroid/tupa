import { Button, calm, IconButton } from '@tupa/controls';
import { type PointerEvent, useLayoutEffect, useRef, useState } from 'react';
import { useTranslations } from '../../core/i18n';
import { FormSheet, type OpenSheet } from './index';

export interface Ordered {
  id: string;
  title: string;
}
/** The same things with the one at `from` standing at `to`. */
export const movedTo = <T,>(all: readonly T[], from: number, to: number) => {
  const next = [...all];
  next.splice(Math.max(0, Math.min(all.length - 1, to)), 0, ...next.splice(from, 1));
  return next;
};

/**
 * Puts a list in an order of one's own. The handle drags a line, and the two arrows move it for
 * those who can't drag. `onReset` goes back to the order that the app makes.
 */
export function OrderSheet({
  items,
  onSave,
  onReset,
  ...sheet
}: OpenSheet & {
  items: readonly Ordered[];
  onSave: (ids: string[]) => Promise<void>;
  onReset?: { label: string; run: () => Promise<unknown> } | undefined;
}) {
  const t = useTranslations('order');
  const [list, setList] = useState(items);
  const [held, setHeld] = useState<string>();
  const root = useRef<HTMLOListElement>(null);
  const places = useRef(new Map<string, number>());
  const drag = useRef<{ id: string; pointer: number }>(undefined);

  /** Remembers where the lines stand, and puts them in the new order. */
  const move = (from: number, to: number) => {
    for (const row of root.current!.children as unknown as HTMLElement[])
      places.current.set(row.dataset.id!, row.offsetTop);
    setList(movedTo(list, from, to));
  };
  // The others glide out of the way.
  useLayoutEffect(() => {
    for (const row of root.current!.children as unknown as HTMLElement[]) {
      const way = (places.current.get(row.dataset.id!) ?? row.offsetTop) - row.offsetTop;
      if (!way || calm()) continue;
      row.animate([{ translate: `0 ${way}px` }, { translate: 'none' }], {
        ...{ duration: 220, easing: 'cubic-bezier(0.3, 0.9, 0.25, 1)' },
      });
    }
    places.current.clear();
  }, [list]);
  const onMove = ({ pointerId, clientY }: PointerEvent) => {
    if (drag.current?.pointer !== pointerId) return;
    const { id } = drag.current;
    const from = list.findIndex((one) => one.id === id);
    // Places without the motion that a line may still be in.
    const y = clientY - root.current!.getBoundingClientRect().top;
    const rows = [...root.current!.children] as HTMLElement[];
    const under = rows.findIndex((row) => y < row.offsetTop + row.offsetHeight);
    const to = under < 0 ? rows.length - 1 : under;
    if (to !== from) move(from, to);
  };
  const end = () => {
    drag.current = undefined;
    setHeld(undefined);
  };
  return (
    <FormSheet
      {...sheet}
      title={t('title')}
      isBegun={list !== items}
      onSave={() => onSave(list.map(({ id }) => id))}
    >
      <ol ref={root} className="a-order">
        {list.map(({ id, title }, at) => (
          <li key={id} data-id={id} data-held={held === id || undefined}>
            <span
              className="a-order-grip"
              aria-hidden="true"
              onPointerDown={(event) => {
                if (event.button) return;
                event.preventDefault();
                event.currentTarget.setPointerCapture(event.pointerId);
                drag.current = { id, pointer: event.pointerId };
                setHeld(id);
              }}
              onPointerMove={onMove}
              onPointerUp={end}
              onPointerCancel={end}
            />
            <b>{title}</b>
            <IconButton
              variant="ghost"
              icon="down"
              className="a-order-up"
              label={t('up', { title })}
              disabled={at === 0}
              onClick={() => move(at, at - 1)}
            />
            <IconButton
              variant="ghost"
              icon="down"
              label={t('down', { title })}
              disabled={at === list.length - 1}
              onClick={() => move(at, at + 1)}
            />
          </li>
        ))}
      </ol>
      {onReset && (
        <Button
          variant="ghost"
          onClick={() => {
            sheet.onClose();
            void onReset.run();
          }}
        >
          {onReset.label}
        </Button>
      )}
    </FormSheet>
  );
}
