import {
  type HTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';
import { clamp, mix, smooth } from '../engine/motion';
import { onFrame, wake } from '../engine/stage';
import { useBrowserLayoutEffect, useLatest, useSpring } from '../hooks';

const GAP = 8;
const EDGE = 12;

export interface PopupProps extends HTMLAttributes<HTMLDivElement> {
  open: boolean;
  onClose: () => void;
  /** The field it belongs to. It lies below, or above when there is more room. */
  anchor: RefObject<HTMLElement | null>;
  /** At least this wide, also when the field is narrow. */
  minWidth?: number;
  maxHeight?: number;
  /** What scrolls is fine with this much room below, and stays there instead of going above. */
  enough?: number;
  children: ReactNode;
}

/**
 * What a field opens: a calendar, a time or a list. It is a popover with its own surface, because a
 * sheet covers the glass of the page. Escape and a press outside close it, and a sheet around it
 * stays open.
 */
export const Popup = ({
  open,
  onClose,
  anchor,
  minWidth = 0,
  maxHeight = Infinity,
  enough = Infinity,
  children,
  className = '',
  ...props
}: PopupProps) => {
  const ref = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const amount = useSpring(0, 'morph');
  const height = useSpring(0, 'morph');
  const upward = useRef(false);
  // The content stays while the popup closes.
  const [isShown, setShown] = useState(open);
  // It closes as it was, also when the choice changes what it holds.
  const held = useRef(children);
  if (open) held.current = children;
  if (open && !isShown) setShown(true);
  const latest = useLatest({ open, onClose, minWidth, maxHeight, enough });

  useBrowserLayoutEffect(() => {
    const popup = ref.current!;
    if (open) {
      if (!popup.matches(':popover-open')) {
        popup.showPopover();
        height.set(0);
      }
      amount.to(1, 'morph');
    } else amount.to(0, 'lead');
    wake();
  }, [amount, height, open]);

  useEffect(() => {
    if (!isShown) return;
    const popup = ref.current!;
    const content = inner.current!;
    const controller = new AbortController();
    const { signal } = controller;
    let isPlaced = false;
    let from: DOMRect | undefined;

    const place = () => {
      const field = anchor.current;
      if (!field) return;
      const isOpen = latest.current.open;
      if (!isOpen && amount.x < 0.02) {
        if (popup.matches(':popover-open')) popup.hidePopover();
        setShown(false);
        return;
      }
      // While it closes it stays where it was, also when its button moves away.
      if (isOpen || !from) from = field.getBoundingClientRect();
      // The keyboard of a phone covers a part of the page that is not in the visual viewport.
      const view = visualViewport;
      const top = (view?.offsetTop ?? 0) + EDGE;
      const bottom = (view ? view.offsetTop + view.height : innerHeight) - EDGE;
      const wanted = Math.min(content.offsetHeight, latest.current.maxHeight);
      const below = bottom - from.bottom - GAP;
      const above = from.top - GAP - top;
      if (!isPlaced)
        upward.current = below < Math.min(wanted, latest.current.enough) && above > below;
      const room = upward.current ? above : below;
      // Without room on either side it covers the field instead of getting too small to use.
      const least = Math.min(wanted, latest.current.enough);
      const full = Math.min(wanted, Math.max(room, Math.min(least, bottom - top)));
      if (!isPlaced || !height.x) height.set(full);
      else if (height.target !== full) height.to(full);
      isPlaced = true;
      const shown = height.x * mix(0.4, 1, clamp(amount.x, 0, 1.04));
      // In a sheet it stays within the sheet.
      const sheet = popup.closest('.t-sheet')?.getBoundingClientRect();
      const inset = sheet && from.left - sheet.left > EDGE ? EDGE : 0;
      const [minLeft, maxRight] = sheet
        ? [sheet.left + inset, sheet.right - inset]
        : [EDGE, innerWidth - EDGE];
      const width = Math.min(Math.max(from.width, latest.current.minWidth), maxRight - minLeft);
      // A popup wider than its field lines up with the side that has room.
      const isPast = from.left + width > maxRight;
      const left = Math.max(minLeft, isPast ? from.right - width : from.left);
      const start = upward.current
        ? Math.max(top, from.top - GAP - full) + full - shown
        : Math.min(from.bottom + GAP, Math.max(top, bottom - full));
      popup.style.width = `${width}px`;
      popup.style.height = `${shown}px`;
      popup.style.left = `${left}px`;
      popup.style.top = `${start}px`;
      popup.style.opacity = String(smooth(0.05, 0.6, amount.x));
      popup.toggleAttribute('data-ready', isOpen && amount.x > 0.85);
      popup.toggleAttribute('data-upward', upward.current);
    };
    place();
    const stop = onFrame(place);
    const resize = new ResizeObserver(() => wake());
    resize.observe(content);
    const follow = () => {
      place();
      wake();
    };
    addEventListener('scroll', follow, { signal, capture: true, passive: true });
    addEventListener('resize', follow, { signal });
    visualViewport?.addEventListener('resize', follow, { signal });
    addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape' || event.isComposing || !latest.current.open) return;
        event.preventDefault(); // Keeps a sheet around it open.
        latest.current.onClose();
      },
      { signal, capture: true },
    );
    addEventListener(
      'pointerdown',
      (event) => {
        const target = event.target as Node;
        if (!latest.current.open || popup.contains(target) || anchor.current?.contains(target))
          return;
        latest.current.onClose();
      },
      { signal },
    );
    return () => {
      controller.abort();
      stop();
      resize.disconnect();
    };
  }, [amount, anchor, height, isShown, latest]);

  return (
    <div
      ref={ref}
      popover="manual"
      {...props}
      className={`t-popup ${className}`.trim()}
      inert={!open}
      onBlur={(event) => {
        props.onBlur?.(event);
        const next = event.relatedTarget;
        if (next && !ref.current?.contains(next) && !anchor.current?.contains(next)) onClose();
      }}
    >
      <div ref={inner} className="t-popup-content">
        {isShown && held.current}
      </div>
    </div>
  );
};

/** Moves the focus with the arrow keys in a grid of buttons, and stops at its edges. */
export const moveInGrid = (event: KeyboardEvent<HTMLElement>, columns: number) => {
  const all = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled)')];
  const index = all.indexOf(document.activeElement as HTMLElement);
  const steps: Record<string, number> = {
    ArrowRight: 1,
    ArrowLeft: -1,
    ArrowDown: columns,
    ArrowUp: -columns,
    Home: -index,
    End: all.length - 1 - index,
  };
  const step = steps[event.key];
  if (index < 0 || step === undefined) return;
  event.preventDefault();
  all[index + step]?.focus();
};
