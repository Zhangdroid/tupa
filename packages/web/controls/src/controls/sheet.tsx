import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { materials, scheme } from '../engine/materials';
import { clamp } from '../engine/motion';
import { addSheet, onFrame, shapeOf, wake } from '../engine/stage';
import { useLatest, useSpring } from '../hooks';
import { useGrowth } from './growth';
import { addSheetToast, type ToastOptions, toastTime } from './toast';

/** How far each card starts below the one before it, in pixels. */
const TRAIL = 40;

export interface SheetProps {
  open: boolean;
  /** Called with false when the person closes the sheet. */
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  /** For a list to read before choosing an action. Tab reaches its first control. */
  focusTitle?: boolean;
  /** Scrolls when it is taller than the screen. */
  children: ReactNode;
  /** Stays below the scrolling part. Usually the button that finishes the form. */
  footer?: ReactNode;
  id?: string;
  /** False where the sheet changes the page behind it, which must be seen as it is. */
  dims?: boolean;
}

/**
 * A bottom sheet on a native modal dialog. Drag the grabber down to close it. Its height follows its
 * content smoothly. Its cards trail behind it, each a little more than the one above.
 */
export const Sheet = ({
  open,
  onOpenChange,
  title,
  children,
  footer,
  id,
  dims = true,
  focusTitle = false,
}: SheetProps) => {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const holderRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const grabberRef = useRef<HTMLDivElement>(null);
  const progress = useSpring(0, 'morph');
  const offset = useSpring(0, 'drag');
  /** How much of the page the keyboard of a phone covers. The sheet stands on it. */
  const covered = useSpring(0, 'morph');
  useGrowth(surfaceRef, '.t-sheet-body');
  const [note, setNote] = useState<
    { message: string; at: number; undoLabel: string } & ToastOptions
  >();
  const [noted, setNoted] = useState(false);
  useEffect(() => {
    if (!open) return;
    let timer = 0;
    const stop = addSheetToast(
      (message, options) => {
        setNote({ message, at: Date.now(), ...options });
        setNoted(true);
        clearTimeout(timer);
        timer = window.setTimeout(() => setNoted(false), toastTime(options));
      },
      () => setNoted(false),
    );
    return () => {
      stop();
      clearTimeout(timer);
      setNoted(false);
    };
  }, [open]);
  const requestClose = useLatest(() => onOpenChange(false));

  useEffect(() => {
    const dialog = dialogRef.current!;
    if (open) {
      headingRef.current!.removeAttribute('tabindex');
      if (!dialog.open) dialog.showModal();
      // The browser starts in the first field. One that is filled in already needs no keyboard yet.
      let first = document.activeElement;
      // Where the page of the sheet scrolls, the browser takes that page itself for the first one.
      if (!focusTitle && first?.matches('.t-sheet-body')) {
        first =
          [...first.querySelectorAll<HTMLElement>('input, textarea, select, button, a[href]')].find(
            (one) => !(one as HTMLInputElement).disabled && one.offsetParent,
          ) ?? first;
        (first as HTMLElement).focus({ preventScroll: true });
      }
      if (focusTitle || (first?.matches('input, textarea') && (first as HTMLInputElement).value)) {
        const heading = headingRef.current!;
        heading.tabIndex = -1;
        heading.focus();
      }
      offset.set(0);
      progress.to(1);
    } else {
      progress.to(0);
      offset.to(0);
    }
  }, [focusTitle, offset, open, progress]);

  useEffect(() => {
    const dialog = dialogRef.current!;
    const surface = surfaceRef.current!;
    const grabber = grabberRef.current!;
    const controller = new AbortController();
    const { signal } = controller;
    let trailing = 0;
    // Springs and not CSS, so that the glass of a card and its words stay together.
    const trail = () => {
      const left = progress.target ? 1 - progress.x : 0;
      if (left === trailing) return;
      trailing = left;
      const cards = surface.querySelectorAll<HTMLElement>('.t-sheet-body .t-card');
      [...cards]
        .filter((card) => card.closest('dialog') === dialog)
        .forEach((card, index) => {
          card.style.translate = left ? `0 ${left * Math.min(index, 4) * TRAIL}px` : '';
        });
    };
    const place = () => {
      trail();
      const hidden = (1 - progress.x) * (surface.offsetHeight + 30);
      surface.style.transform = `translateY(${hidden + offset.x - covered.x}px)`;
    };
    const stopFrame = onFrame(() => {
      if (!dialog.open) return;
      place();
      if (!progress.target && progress.x < 0.015) dialog.close();
    });
    const stopSheet = addSheet({
      element: dialog,
      body: bodyRef.current!,
      holder: holderRef.current!,
      canvas: canvasRef.current!,
      scrim: () => (dims ? clamp(progress.x) * 0.42 : 0),
      glass: () => ({
        ...materials.bar(),
        frost: 2.6,
        tint: scheme([0.95, 0.955, 0.95, 0.84], [0.13, 0.14, 0.15, 0.82]),
        s: [shapeOf(surface)],
        bz: 18,
        h: 14,
      }),
    });

    const view = visualViewport;
    const makeRoom = () => {
      // Someone who has zoomed in sees less of the page too, but there is no keyboard.
      const free = view && view.scale === 1 ? view.height + view.offsetTop : innerHeight;
      const height = innerHeight - free > 80 ? innerHeight - free : 0;
      if (height === covered.target) return;
      covered.to(height);
      surface.style.setProperty('--covered', `${height}px`);
      wake();
    };
    makeRoom();
    view?.addEventListener('resize', makeRoom, { signal });
    view?.addEventListener('scroll', makeRoom, { signal });

    let drag: { start: number; y: number; time: number; speed: number } | null = null;
    grabber.addEventListener(
      'pointerdown',
      (event) => {
        drag = { start: event.clientY, y: event.clientY, time: event.timeStamp, speed: 0 };
        grabber.setPointerCapture(event.pointerId);
      },
      { signal },
    );
    grabber.addEventListener(
      'pointermove',
      (event) => {
        if (!drag) return;
        const distance = event.clientY - drag.start;
        const elapsed = Math.max(1, event.timeStamp - drag.time);
        drag.speed = 0.6 * drag.speed + (0.4 * (event.clientY - drag.y)) / elapsed;
        drag.y = event.clientY;
        drag.time = event.timeStamp;
        offset.to(distance > 0 ? distance : -((-distance) ** 0.7));
      },
      { signal },
    );
    const release = (event: PointerEvent) => {
      if (!drag) return;
      const { start, speed } = drag;
      drag = null;
      if (event.clientY - start > surface.offsetHeight * 0.35 || speed > 0.5) {
        requestClose.current();
      }
      // It also goes back up when the page keeps it open.
      offset.to(0);
    };
    grabber.addEventListener('pointerup', release, { signal });
    grabber.addEventListener('pointercancel', release, { signal });
    return () => {
      controller.abort();
      stopFrame();
      stopSheet();
      if (dialog.open) dialog.close();
    };
  }, [covered, dims, offset, progress, requestClose]);

  return (
    <dialog
      ref={dialogRef}
      id={id}
      className="t-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        // A file picker inside the sheet sends its own cancel event.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        onOpenChange(false);
      }}
    >
      <div className="t-scrim" onClick={() => onOpenChange(false)} />
      <div ref={surfaceRef} className="t-sheet">
        <div ref={grabberRef} className="t-grabber" />
        <h2 ref={headingRef} id={titleId}>
          {title}
        </h2>
        <div ref={bodyRef} className="t-sheet-body">
          <div ref={holderRef} className="t-sheet-glass" aria-hidden="true">
            <canvas ref={canvasRef} />
          </div>
          <div className="t-sheet-content">{children}</div>
        </div>
        {footer && <div className="t-sheet-footer">{footer}</div>}
        <div className="t-note" role="status" data-on={noted || undefined} inert={!noted}>
          <span key={note?.at}>{note?.message}</span>
          {note?.onUndo && (
            <button
              type="button"
              className="t-toast-action"
              onClick={() => {
                setNoted(false);
                note.onUndo!();
              }}
            >
              {note.undoLabel}
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
};
