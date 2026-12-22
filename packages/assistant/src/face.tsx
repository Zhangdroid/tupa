import { type CSSProperties, useEffect, useRef } from 'react';

export interface FaceProps {
  /** The windows are lit once the assistant can answer. */
  lit?: boolean;
  /** Looks around while it works. */
  busy?: boolean;
  size?: number;
}

/** A pointer this far away turns the eyes as far as they go. */
const REACH = 320;

/**
 * The assistant: a stone of the house with two windows. They light up when somebody is in, look
 * at the pointer and blink when it comes close.
 */
export const Face = ({ lit = true, busy = false, size = 44 }: FaceProps) => {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!lit || busy) return;
    if (!matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) return;
    let frame = 0;
    let [x, y] = [0, 0];
    const look = () => {
      frame = 0;
      const face = ref.current;
      if (!face) return;
      const box = face.getBoundingClientRect();
      const across = x - box.x - box.width / 2;
      const down = y - box.y - box.height / 2;
      const far = Math.max(REACH, Math.hypot(across, down));
      face.style.setProperty('--look-x', `${((across / far) * 4).toFixed(2)}px`);
      face.style.setProperty('--look-y', `${((down / far) * 3).toFixed(2)}px`);
    };
    const onMove = (event: PointerEvent) => {
      ({ clientX: x, clientY: y } = event);
      frame ||= requestAnimationFrame(look);
    };
    addEventListener('pointermove', onMove, { passive: true });
    return () => {
      removeEventListener('pointermove', onMove);
      cancelAnimationFrame(frame);
    };
  }, [busy, lit]);
  return (
    <svg
      ref={ref}
      className="ts-face"
      viewBox="0 0 44 44"
      aria-hidden="true"
      data-lit={lit || undefined}
      data-busy={busy || undefined}
      style={{ '--size': `${size}px` } as CSSProperties}
    >
      <path d="M3 32V21a19 19 0 0 1 38 0v11a9 9 0 0 1-9 9H12a9 9 0 0 1-9-9Z" />
      <g>
        <path d="M12 28.5v-8.5a3.5 3.5 0 0 1 7 0v8.5Z" />
        <path d="M25 28.5v-8.5a3.5 3.5 0 0 1 7 0v8.5Z" />
      </g>
    </svg>
  );
};
