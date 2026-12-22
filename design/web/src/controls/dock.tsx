import { type ReactNode, useEffect, useRef, useState } from 'react';
import { type GlassItem, grow, materials, scheme, type Shape } from '../engine/materials';
import { calm, clamp, mix, smooth } from '../engine/motion';
import { drawLens, setDock, shapeOf, wake } from '../engine/stage';
import { useLatest, useSpring } from '../hooks';
import { Icon, type IconName } from '../icon';
import { type Choice, useSegments } from './segmented';

const SIZE = 64;
const TOAST_MS = 3800;

export interface ToastOptions {
  /** Adds an undo button. */
  onUndo?: () => void;
}
type ShowToast = (message: string, options: ToastOptions) => void;
let showToast: ShowToast | undefined;

/** Shows a short message that separates from the toolbar. Needs a Dock on the page. */
export const toast = (message: string, options: ToastOptions = {}) => showToast?.(message, options);

export interface AddItem {
  id: string;
  label: string;
  icon: IconName;
}

export interface DockProps<T extends string> {
  pages: readonly Choice<T>[];
  value: T | undefined;
  onValueChange: (value: T) => void;
  /** The add button and its panel. Leave it out where nothing can be added. */
  add?: { title: ReactNode; items: readonly AddItem[]; onSelect: (id: string) => void };
  /** Sits in front of the pages, on the same glass. The app sets its size and may animate it. */
  brand?: ReactNode;
  labels: { navigation: string; add: string; close: string; undo: string };
}

/**
 * The bottom toolbar, its add panel and the toast are one body of glass. The panel grows out of the
 * add button and the toast separates from the toolbar. Pass it to the `dock` prop of the Stage.
 */
export const Dock = <T extends string>({
  pages,
  value,
  onValueChange,
  add,
  brand,
  labels,
}: DockProps<T>) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const brandRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLSpanElement>(null);
  const addRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const toastRef = useRef<HTMLDivElement>(null);
  const messageRef = useRef<HTMLSpanElement>(null);
  const undoRef = useRef<HTMLButtonElement>(null);

  const [open, setOwnOpen] = useState(false);
  const isOpen = useLatest(open);
  const expanded = useSpring(0, 'morph');
  const hasAdd = add !== undefined;
  const index = pages.findIndex((page) => page.value === value);
  const click = useSegments(navRef, {
    count: pages.length,
    index,
    onSelect: (next) => {
      const page = pages[next];
      if (page) onValueChange(page.value);
    },
    dockOpen: () => expanded.x,
  });

  /* Add panel */
  // The panel opens under the pointer. Hover starts only after it is open and the mouse has moved,
  // otherwise an item flashes while the panel is still growing.
  const openedAt = useRef<[number, number]>([0, 0]);
  const canHover = useRef(false);
  const selecting = useRef(0);
  const setOpen = (next: boolean) => {
    setOwnOpen(next);
    expanded.to(+next);
  };
  const close = useLatest(() => setOpen(false));
  useEffect(() => () => clearTimeout(selecting.current), []);
  useEffect(() => {
    if (!hasAdd) close.current();
  }, [close, hasAdd]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const { signal } = controller;
    addEventListener(
      'pointermove',
      (event) => {
        if (canHover.current || event.pointerType !== 'mouse' || expanded.x <= 0.9) return;
        const [x, y] = openedAt.current;
        canHover.current = Math.hypot(event.clientX - x, event.clientY - y) > 6;
      },
      { passive: true, signal },
    );
    addEventListener(
      'pointerdown',
      (event) => {
        if (!addRef.current?.contains(event.target as Node)) close.current();
      },
      { signal },
    );
    addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape') return;
        close.current();
        toggleRef.current?.focus();
      },
      { signal },
    );
    return () => controller.abort();
  }, [close, expanded, open]);

  /* Highlight. DOM backgrounds are covered by glass here, so it is drawn as glass. */
  const highlight = useSpring(0, 'lead');
  useEffect(() => {
    let highlighted: Element | null = null;
    const isItem = (element: Element) => element.classList.contains('t-add-item');
    return drawLens(rootRef.current!, () => {
      const root = rootRef.current!;
      const focused = root.querySelector(':focus-visible');
      const showsFocus = focused && (!isItem(focused) || (isOpen.current && expanded.x > 0.9));
      const target =
        (isOpen.current && canHover.current && root.querySelector('.t-add-item:hover')) ||
        (showsFocus ? focused : null);
      if (target) highlighted = target;
      if (!isOpen.current && !target) highlight.set(0);
      else if (highlight.target !== Number(Boolean(target))) highlight.to(Number(Boolean(target)));
      if (!highlighted?.isConnected || highlight.x <= 0.01) return null;
      const inset = highlighted === toggleRef.current ? -6 : isItem(highlighted) ? 0 : -4;
      return {
        ...materials.highlight(clamp(highlight.x)),
        s: [grow(shapeOf(highlighted), inset)],
      };
    });
  }, [expanded, highlight, isOpen]);

  /* Toast */
  const shown = useSpring(0, 'morph');
  const pulled = useSpring(0, 'morph');
  const toastWidth = useRef(0);
  const undo = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    const box = toastRef.current!;
    const action = undoRef.current!;
    const controller = new AbortController();
    const { signal } = controller;
    let timer = 0;
    let pull: { y: number; time: number } | null = null;
    const hideAfter = (ms: number) => {
      clearTimeout(timer);
      timer = window.setTimeout(() => shown.to(0), ms);
    };
    const show: ShowToast = (message, { onUndo }) => {
      undo.current = onUndo;
      messageRef.current!.textContent = message;
      action.hidden = !onUndo;
      box.style.paddingRight = onUndo ? '6px' : '22px';
      box.style.width = 'max-content';
      toastWidth.current = Math.min(box.offsetWidth, innerWidth - 32);
      if (shown.target === 1) shown.kick(3);
      pulled.set(0);
      shown.to(1);
      hideAfter(TOAST_MS);
    };
    showToast = show;
    action.addEventListener(
      'click',
      () => {
        shown.to(0);
        undo.current?.();
      },
      { signal },
    );
    box.addEventListener(
      'pointerdown',
      (event) => {
        if (event.target === action) return;
        pull = { y: event.clientY, time: event.timeStamp };
        box.setPointerCapture(event.pointerId);
        clearTimeout(timer);
      },
      { signal },
    );
    box.addEventListener(
      'pointermove',
      (event) => {
        if (!pull) return;
        const distance = event.clientY - pull.y;
        pulled.to(distance > 0 ? distance : distance / 4, 'drag');
      },
      { signal },
    );
    const release = (event: PointerEvent) => {
      if (!pull) return;
      const distance = event.clientY - pull.y;
      const speed = distance / Math.max(1, event.timeStamp - pull.time);
      pull = null;
      if (distance > 26 || speed > 0.3) shown.to(0);
      else {
        pulled.to(0, 'morph');
        hideAfter(2200);
      }
    };
    box.addEventListener('pointerup', release, { signal });
    box.addEventListener('pointercancel', release, { signal });
    return () => {
      controller.abort();
      clearTimeout(timer);
      if (showToast === show) showToast = undefined;
    };
  }, [pulled, shown]);

  /* The glass, which also places the elements on it */
  useEffect(() => {
    const place = (element: HTMLElement, [x, y, width, height]: Shape) => {
      element.style.left = `${x}px`;
      element.style.top = `${y}px`;
      element.style.width = `${width}px`;
      element.style.height = `${height}px`;
    };
    const glass = (): GlassItem => {
      const nav = navRef.current!;
      const amount = expanded.x;
      const isExpanded = clamp(amount);
      const grown = clamp(amount, 0, 1.08);
      const navShape = shapeOf(nav);
      const brandWidth = brandRef.current?.offsetWidth ?? 0;
      navShape[0] -= brandWidth;
      navShape[2] += brandWidth;
      const shapes: Shape[] = [];
      let toolbarTop = navShape[1];
      nav.style.opacity = String(1 - smooth(0, 0.45, amount));

      const [box, panel, slot] = [addRef.current, panelRef.current, slotRef.current];
      if (box && panel && slot) {
        const anchor = slot.getBoundingClientRect();
        const panelWidth = Math.min(330, innerWidth - 32);
        const panelHeight = panel.offsetHeight || 300;
        const width = mix(SIZE, panelWidth, grown);
        const height = mix(SIZE, panelHeight, clamp(amount * 1.04, 0, 1.08));
        const addShape: Shape = [
          mix(anchor.left, (innerWidth - panelWidth) / 2, grown),
          anchor.bottom - height,
          width,
          height,
          mix(32, 36, isExpanded),
        ];
        place(box, addShape);
        panel.style.opacity = String(smooth(0.45, 0.95, amount));
        panel.style.visibility = amount > 0.05 ? 'visible' : 'hidden';
        panel.style.width = `${panelWidth}px`;
        const cross = toggleRef.current?.querySelector('svg');
        if (cross) cross.style.transform = `rotate(${amount * 135}deg)`;
        // While the panel is open the toolbar hides inside it.
        shapes.push(
          [
            mix(navShape[0], (innerWidth - panelWidth * 0.7) / 2, isExpanded),
            mix(navShape[1], anchor.bottom - SIZE, isExpanded),
            mix(navShape[2], panelWidth * 0.7, isExpanded),
            SIZE,
            SIZE / 2,
          ],
          addShape,
        );
        toolbarTop = mix(navShape[1], anchor.bottom - panelHeight, isExpanded);
      } else shapes.push([navShape[0], navShape[1], navShape[2], navShape[3], navShape[3] / 2]);

      let blend = 16 + 44 * Math.sin(Math.PI * isExpanded);
      const message = toastRef.current!;
      const visible = shown.x > 0.01 || shown.target > 0;
      message.style.visibility = visible ? 'visible' : 'hidden';
      if (visible) {
        const progress = clamp(shown.x, 0, 1.1);
        const y = mix(toolbarTop + 6, toolbarTop - 66 + pulled.x, progress);
        const blob = mix(70, toastWidth.current, smooth(0.25, 1, progress));
        shapes.push([(innerWidth - blob) / 2, y, blob, 54, 27]);
        blend = Math.max(
          blend,
          16 + 44 * (1 - smooth(0.6, 1, progress)),
          16 + 30 * smooth(6, 40, pulled.x),
        );
        const { current: full } = toastWidth;
        place(message, [(innerWidth - full) / 2, y, full, 54, 0]);
        message.style.opacity = String(smooth(0.55, 1, progress));
      }
      return {
        ...materials.bar(),
        s: shapes,
        k: blend,
        frost: mix(1.7, 2.4, isExpanded),
        tint: scheme(
          [0.955, 0.96, 0.955, mix(0.62, 0.78, isExpanded)],
          [0.15, 0.16, 0.17, mix(0.58, 0.76, isExpanded)],
        ),
        bz: 18,
        h: 16,
        base: 3,
        ch: 0.015,
        // The frosted glass is enough for the toolbar. Only the open panel casts a shadow.
        sh: scheme(0.12, 0.34) * clamp(isExpanded),
        shB: 28,
      };
    };
    return setDock({ root: rootRef.current!, glass });
  }, [expanded, pulled, shown]);

  return (
    <div ref={rootRef} className="t-dock">
      {brand && (
        <div ref={brandRef} className="t-dock-brand">
          {brand}
        </div>
      )}
      <nav
        ref={navRef}
        className="t-segmented t-dock-nav"
        aria-label={labels.navigation}
        inert={open}
      >
        {pages.map((page, position) => (
          <button
            key={page.value}
            type="button"
            aria-current={position === index ? 'page' : undefined}
            onClick={() => click(position)}
          >
            {page.label}
          </button>
        ))}
      </nav>
      {add && (
        <>
          <span ref={slotRef} className="t-dock-slot" />
          <div ref={addRef} className="t-add" onPointerOver={() => wake(200)}>
            <button
              ref={toggleRef}
              type="button"
              className="t-add-toggle"
              aria-label={open ? labels.close : labels.add}
              aria-expanded={open}
              onClick={(event) => {
                openedAt.current = [event.clientX, event.clientY];
                canHover.current = false;
                setOpen(!open);
              }}
            >
              <Icon name="plus" />
            </button>
            <div ref={panelRef} className="t-add-panel" inert={!open}>
              <p>{add.title}</p>
              {add.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="t-add-item"
                  onClick={() => {
                    setOpen(false);
                    // The panel is mostly closed before the next thing opens.
                    selecting.current = window.setTimeout(
                      () => add.onSelect(item.id),
                      calm() ? 0 : 260,
                    );
                  }}
                >
                  <Icon name={item.icon} />
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
      <div ref={toastRef} className="t-toast" role="status" aria-live="polite">
        <span ref={messageRef} />
        <button ref={undoRef} type="button" className="t-toast-action">
          {labels.undo}
        </button>
      </div>
    </div>
  );
};
