import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { materials, scheme } from '../engine/materials';
import { clamp, mix, smooth } from '../engine/motion';
import { addMenu, onFrame, shapeOf } from '../engine/stage';
import { useControlled, useGlass, useLatest, useSpring } from '../hooks';
import { Icon, type IconName } from '../icon';

export interface MenuItem<T extends string> {
  value: T;
  label: string;
  icon?: IconName;
}

export interface MenuProps<T extends string> {
  items: readonly MenuItem<T>[];
  value?: T;
  defaultValue?: T;
  onValueChange?: (value: T) => void;
  'aria-label': string;
  id?: string;
}

const GAP = 10;
/** A sheet covers the glass of the page, so a menu in one is a popover with its own surface. */
const placePopover = (list: HTMLElement, button: HTMLElement, amount: number) => {
  const from = button.getBoundingClientRect();
  const below = innerHeight - from.bottom - GAP * 2;
  const above = from.top - GAP * 2;
  const upward = below < list.scrollHeight && above > below;
  const height = Math.min(list.scrollHeight, upward ? above : below) * mix(0.3, 1, amount);
  list.style.height = `${height}px`;
  list.style.width = `${from.width}px`;
  list.style.left = `${from.left}px`;
  list.style.top = `${upward ? from.top - GAP - height : from.bottom + GAP}px`;
  list.style.overflowY = amount > 0.98 ? 'auto' : 'hidden';
};

/** A menu for one choice. It flows out of its button and then separates from it. */
export const Menu = <T extends string>({
  items,
  value,
  defaultValue,
  onValueChange,
  'aria-label': label,
  id,
}: MenuProps<T>) => {
  const [selected, setSelected] = useControlled<T | undefined>(
    value,
    defaultValue ?? items[0]?.value,
    (next) => {
      if (next !== undefined) onValueChange?.(next);
    },
  );
  const [open, setOwnOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const progress = useSpring(0, 'morph');
  const isOpen = useLatest(open);
  useGlass(buttonRef, 'button');

  const setOpen = (next: boolean) => {
    if (next === open) return;
    const list = listRef.current;
    if (next && list?.popover && !list.matches(':popover-open')) list.showPopover();
    setOwnOpen(next);
    progress.to(+next, next ? 'morph' : 'lead');
  };
  const close = useLatest(() => setOpen(false));

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const { signal } = controller;
    addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault(); // Keeps a sheet around the menu open.
        close.current();
        buttonRef.current?.focus();
      },
      { signal },
    );
    addEventListener(
      'pointerdown',
      (event) => {
        if (!root.current?.contains(event.target as Node)) close.current();
      },
      { signal },
    );
    return () => controller.abort();
  }, [close, open]);

  useEffect(() => {
    const element = root.current!;
    const button = buttonRef.current!;
    const list = listRef.current!;
    if (element.closest('dialog')) list.popover = 'manual';
    const isLive = () => isOpen.current || progress.x >= 0.01;
    const stopFrame = onFrame(() => {
      const amount = progress.x;
      if (list.popover && !isLive() && list.matches(':popover-open')) list.hidePopover();
      const shown = amount > 0.02 && (isOpen.current || amount > 0.3);
      list.style.visibility = shown ? 'visible' : 'hidden';
      list.style.opacity = String(smooth(0.35, 0.95, amount));
      list.style.pointerEvents = isOpen.current ? 'auto' : 'none';
    });
    const stopMenu = addMenu({
      root: element,
      isLive,
      highlight() {
        const option =
          isOpen.current &&
          progress.x > 0.6 &&
          list.querySelector('button:hover,button:focus-visible');
        return option ? [{ ...materials.highlight(), s: [shapeOf(option)] }] : [];
      },
      glass() {
        element.toggleAttribute('data-notext', isLive());
        if (!isLive()) return [];
        if (list.popover) {
          placePopover(list, button, clamp(progress.x, 0, 1.1));
          return [];
        }
        const from = shapeOf(button);
        const box = list.getBoundingClientRect();
        const amount = clamp(progress.x, 0, 1.1);
        const top = mix(from[1], box.top, smooth(0, 0.8, amount));
        const bottom = mix(from[1] + from[3], box.bottom, amount);
        const width = from[2] * (1 - Math.sin(Math.PI * clamp(amount)) * 0.05);
        const height = Math.max(40, bottom - top);
        const hiddenTop = Math.max(0, top - box.top);
        const hiddenBottom = Math.max(0, box.bottom - top - height);
        list.style.clipPath = `inset(${hiddenTop}px 4px ${hiddenBottom}px 4px round 25px)`;
        return [
          {
            ...materials.bar(),
            frost: 2.2,
            tint: scheme([0.955, 0.96, 0.955, 0.78], [0.15, 0.16, 0.17, 0.74]),
            s: [[from[0] + (from[2] - width) / 2, top, width, height, mix(25, 27, amount)], from],
            k: 46 * (1 - smooth(0.55, 1, amount)) * smooth(0, 0.12, amount) + 1,
            bz: 20,
            h: 26,
          },
        ];
      },
    });
    return () => {
      stopFrame();
      stopMenu();
    };
  }, [isOpen, progress]);

  const options = () => [...(listRef.current?.querySelectorAll('button') ?? [])];
  const onListKey = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const all = options();
    const index = all.findIndex((option) => option === document.activeElement);
    all[(index + step + all.length) % all.length]?.focus();
  };
  return (
    <div ref={root} className="t-menu" id={id}>
      <button
        ref={buttonRef}
        type="button"
        className="t-button"
        data-glass="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => {
          setOpen(!open);
          // Opened from the keyboard: move focus into the list once it is visible.
          if (!open && !event.detail) {
            requestAnimationFrame(() => requestAnimationFrame(() => options()[0]?.focus()));
          }
        }}
      >
        <span className="t-label">
          <span data-value>{items.find((item) => item.value === selected)?.label ?? label}</span>
          <Icon name="down" className="t-chevron" />
        </span>
      </button>
      <div
        ref={listRef}
        className="t-menu-list"
        role="menu"
        aria-label={label}
        data-notext
        onKeyDown={onListKey}
        onBlur={(event) => {
          const next = event.relatedTarget;
          if (next && !root.current?.contains(next)) setOpen(false);
        }}
      >
        {items.map((item) => (
          <button
            key={item.value}
            type="button"
            role="menuitemradio"
            tabIndex={-1}
            aria-checked={item.value === selected}
            onClick={() => {
              setSelected(item.value);
              setOpen(false);
              buttonRef.current?.focus({ preventScroll: true });
            }}
          >
            {item.icon && <Icon name={item.icon} />}
            <span>{item.label}</span>
            <Icon name="check" className="t-menu-check" />
          </button>
        ))}
      </div>
    </div>
  );
};
