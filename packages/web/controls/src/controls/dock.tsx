import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import { type GlassItem, grow, materials, scheme, type Shape } from '../engine/materials';
import { calm, clamp, mix, smooth, type Spring } from '../engine/motion';
import { drawLens, setDock, shapeOf, wake } from '../engine/stage';
import { useBrowserLayoutEffect, useLatest, useSpring } from '../hooks';
import { Icon, type IconName } from '../icon';
import { type Choice, useSegments } from './segmented';
import { setDockToast, type ShowToast, toastTime } from './toast';

const SIZE = 64;

export interface AddItem {
  id: string;
  label: string;
  icon: IconName;
}

/** With `href` it is a link, so it can open in a new tab and works before the scripts do. */
export interface DockPage<T extends string> extends Choice<T> {
  href?: string;
}

export interface DockProps<T extends string> {
  /**
   * The parts of the app to switch between. Without them only the add button is there, in the bottom
   * right corner.
   */
  pages?: readonly DockPage<T>[];
  value?: T | undefined;
  onValueChange?: (value: T) => void;
  /**
   * The add button and its panel. With one item there is nothing to choose, so the button adds it at
   * once. Leave it out where nothing can be added.
   */
  add?: { title: ReactNode; items: readonly AddItem[]; onSelect: (id: string) => void };
  /** Sits in front of the pages, on the same glass. The app sets its size and may animate it. */
  brand?: ReactNode;
  /** Websites keep links in the DOM at display resolution above the glass. */
  nativeLabels?: boolean;
  labels: { navigation: string; add: string; close: string; undo: string };
}

/** The pages in the toolbar. Their selection fades while the add panel is open. */
const DockPages = <T extends string>({
  ref,
  pages,
  value,
  onValueChange,
  expanded,
  label,
  inert,
}: {
  ref: RefObject<HTMLElement | null>;
  pages: readonly DockPage<T>[];
  value: T | undefined;
  onValueChange: ((value: T) => void) | undefined;
  expanded: Spring;
  label: string;
  inert: boolean;
}) => {
  const index = pages.findIndex((page) => page.value === value);
  const click = useSegments(ref, {
    count: pages.length,
    index,
    onSelect: (next) => {
      const page = pages[next];
      if (page) onValueChange?.(page.value);
    },
    dockOpen: () => expanded.x,
  });
  return (
    <nav ref={ref} className="t-segmented t-dock-nav" aria-label={label} inert={inert}>
      {pages.map((page, position) => {
        const current = position === index ? 'page' : undefined;
        if (page.href === undefined)
          return (
            <button
              key={page.value}
              type="button"
              aria-current={current}
              onClick={() => click(position)}
            >
              {page.label}
            </button>
          );
        return (
          <a
            key={page.value}
            href={page.href}
            draggable={false}
            aria-current={current}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              // The page that is open may be further in, so its own link leads somewhere too.
              click(position, true);
            }}
          >
            {page.label}
          </a>
        );
      })}
    </nav>
  );
};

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
  nativeLabels,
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
  const hasPages = Boolean(pages?.length);
  const only = add?.items.length === 1 ? add.items[0] : undefined;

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

  // A language switch can detach the dock before passive cleanup runs. Unregister
  // frame and toast callbacks in the same commit that removes their DOM refs.
  /* Highlight. DOM backgrounds are covered by glass here, so it is drawn as glass. */
  const highlight = useSpring(0, 'lead');
  useBrowserLayoutEffect(() => {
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
  const lifted = useSpring(0, 'morph');
  const toastWidth = useRef(0);
  const toastHeight = useRef(54);
  const undo = useRef<(() => void) | undefined>(undefined);
  const stands = useRef<{ hasAdd: boolean; right: number | undefined; from: number; top: number }>(
    undefined,
  );
  useBrowserLayoutEffect(() => {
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
    const show: ShowToast = (message, options) => {
      const { onUndo } = options;
      undo.current = onUndo;
      messageRef.current!.textContent = message;
      action.hidden = !onUndo;
      box.style.paddingRight = onUndo ? '6px' : '22px';
      box.style.width = 'max-content';
      box.style.height = 'auto';
      // Rounded down, the last word would go to a second line.
      toastWidth.current = box.offsetWidth + 1;
      toastHeight.current = box.offsetHeight;
      if (shown.target === 1) shown.kick(3);
      pulled.set(0);
      shown.to(1);
      hideAfter(toastTime(options));
    };
    const stopShowing = setDockToast(show, () => hideAfter(0), labels.undo);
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
      stopShowing();
    };
  }, [pulled, shown, labels.undo]);

  /* The glass, which also places the elements on it */
  useBrowserLayoutEffect(() => {
    const place = (element: HTMLElement, [x, y, width, height]: Shape) => {
      element.style.left = `${x}px`;
      element.style.top = `${y}px`;
      element.style.width = `${width}px`;
      element.style.height = `${height}px`;
    };
    const glass = (): GlassItem => {
      const nav = navRef.current;
      const amount = expanded.x;
      const isExpanded = clamp(amount);
      const grown = clamp(amount, 0, 1.08);
      const navShape = nav && shapeOf(nav);
      const shapes: Shape[] = [];
      let toolbarTop = navShape ? navShape[1] : innerHeight;
      /** Where the toast ends up, and where it comes from. */
      let toastRight: number | undefined;
      let toastFrom = innerWidth / 2;
      if (navShape) {
        const brandWidth = brandRef.current?.offsetWidth ?? 0;
        navShape[0] -= brandWidth;
        navShape[2] += brandWidth;
        nav.style.opacity = String(1 - smooth(0, 0.45, amount));
      }

      const [box, panel, slot] = [addRef.current, panelRef.current, slotRef.current];
      if (box && panel && slot) {
        const anchor = slot.getBoundingClientRect();
        const panelWidth = Math.min(330, innerWidth - 32);
        const panelHeight = panel.offsetHeight || 300;
        const width = mix(SIZE, panelWidth, grown);
        const height = mix(SIZE, panelHeight, clamp(amount * 1.04, 0, 1.08));
        const addShape: Shape = [
          mix(
            anchor.left,
            navShape ? (innerWidth - panelWidth) / 2 : anchor.right - panelWidth,
            grown,
          ),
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
        if (navShape) {
          // While the panel is open the toolbar hides inside it.
          shapes.push([
            mix(navShape[0], (innerWidth - panelWidth * 0.7) / 2, isExpanded),
            mix(navShape[1], anchor.bottom - SIZE, isExpanded),
            mix(navShape[2], panelWidth * 0.7, isExpanded),
            SIZE,
            SIZE / 2,
          ]);
        } else {
          toastRight = anchor.right;
          toastFrom = anchor.left + SIZE / 2;
        }
        shapes.push(addShape);
        toolbarTop = mix(anchor.bottom - SIZE, anchor.bottom - panelHeight, isExpanded);
      } else if (navShape)
        shapes.push([navShape[0], navShape[1], navShape[2], navShape[3], navShape[3] / 2]);

      let blend = 16 + 44 * Math.sin(Math.PI * isExpanded);
      const message = toastRef.current!;
      const visible = shown.x > 0.01 || shown.target > 0;
      message.style.visibility = visible ? 'visible' : 'hidden';
      // A message stays where it came up, also when the page behind it changes and the plus goes. A
      // plus that comes back needs its place, so the message glides above it.
      const here = { hasAdd: Boolean(box), right: toastRight, from: toastFrom, top: toolbarTop };
      if (!visible || stands.current?.hasAdd === here.hasAdd || lifted.x > 0.999) {
        stands.current = here;
        lifted.set(0);
      } else if (here.hasAdd && lifted.target === 0) lifted.to(1);
      const stand = (stands.current ??= here);
      if (visible) {
        const progress = clamp(shown.x, 0, 1.1);
        const { current: tall } = toastHeight;
        const lift = clamp(lifted.x);
        const top = mix(stand.top, here.top, lift);
        const y = mix(top + 6, top - 12 - tall + pulled.x, progress);
        const blob = mix(70, toastWidth.current, smooth(0.25, 1, progress));
        const { current: full } = toastWidth;
        const leftOf = ({ right }: typeof here) =>
          right === undefined ? (innerWidth - full) / 2 : right - full;
        const left = mix(leftOf(stand), leftOf(here), lift);
        const middle = mix(stand.from, left + full / 2, smooth(0, 1, progress));
        shapes.push([middle - blob / 2, y, blob, tall, 27]);
        blend = Math.max(
          blend,
          16 + 44 * (1 - smooth(0.6, 1, progress)),
          16 + 30 * smooth(6, 40, pulled.x),
        );
        place(message, [left, y, full, tall, 0]);
        message.style.opacity = String(smooth(0.55, 1, progress));
      }
      // Without a toolbar there is only the toast, which rises from below the screen.
      if (!shapes.length) shapes.push([innerWidth / 2, innerHeight + SIZE, 1, 1, 0]);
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
  }, [expanded, lifted, pulled, shown]);

  return (
    <div
      ref={rootRef}
      className="t-dock"
      data-native-labels={nativeLabels ? '' : undefined}
      data-corner={hasPages ? undefined : ''}
    >
      {brand && (
        <div ref={brandRef} className="t-dock-brand">
          {brand}
        </div>
      )}
      {hasPages && (
        <DockPages
          ref={navRef}
          pages={pages!}
          {...{ value, onValueChange, expanded }}
          label={labels.navigation}
          inert={open}
        />
      )}
      {add && (
        <>
          <span ref={slotRef} className="t-dock-slot" />
          <div ref={addRef} className="t-add" onPointerOver={() => wake(200)}>
            <button
              ref={toggleRef}
              type="button"
              className="t-add-toggle"
              aria-label={open ? labels.close : (only?.label ?? labels.add)}
              aria-expanded={only && !open ? undefined : open}
              onClick={(event) => {
                if (only && !open) return add.onSelect(only.id);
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
