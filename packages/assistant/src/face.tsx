import { type CSSProperties, useEffect, useId, useRef } from 'react';

export interface FaceProps {
  /** The windows are lit once the assistant can answer. */
  lit?: boolean;
  /** Looks around while it works. */
  busy?: boolean;
  size?: number;
}

/** A pointer this far away turns the eyes as far as they go. */
const REACH = 320;

const inPlace = { gradientUnits: 'userSpaceOnUse' } as const;
/** A dome that swells a little towards the ground. `AssistantFace.swift` draws the same. */
const STONE =
  'M22 3C33.6 3 41 11.2 41 22.6V29.4C41 37.4 37.4 41 29.4 41H14.6C6.6 41 3 37.4 3 29.4V22.6C3 11.2 10.4 3 22 3Z';
/** One window. The other lies 14.2 to the right. */
const WINDOW =
  'M10.9 26.9V19.5a4 4 0 0 1 8 0v7.4a1.6 1.6 0 0 1-1.6 1.6h-4.8a1.6 1.6 0 0 1-1.6-1.6Z';
/** The depth of the wall, seen above and beside the window because the light comes from there. */
const WALL =
  'M10.8 26.7V18.85a4.45 4.45 0 0 1 8.9 0V26.7a1.9 1.9 0 0 1-1.9 1.9h-5.1a1.9 1.9 0 0 1-1.9-1.9Z';

/**
 * The assistant: a stone of the house with two windows. They light up when somebody is in, look
 * at the pointer and blink when it comes close. The lamp behind a window moves further than the
 * window does, which gives the look its depth.
 */
export const Face = ({ lit = true, busy = false, size = 44 }: FaceProps) => {
  const ref = useRef<SVGSVGElement>(null);
  const id = useId();
  const url = (name: string) => `url(#${id}${name})`;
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
      face.style.setProperty('--look-x', (across / far).toFixed(3));
      face.style.setProperty('--look-y', (down / far).toFixed(3));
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
      <defs>
        <linearGradient id={`${id}stone`} x1="30" y1="3" x2="13" y2="41" {...inPlace}>
          <stop className="ts-bright" />
          <stop className="ts-stone" offset="0.45" />
          <stop className="ts-shade" offset="1" />
        </linearGradient>
        <linearGradient id={`${id}edge`} x1="33" y1="5" x2="18" y2="26" {...inPlace}>
          <stop stopColor="white" stopOpacity="0.32" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}wall`} x1="0" y1="15" x2="0" y2="29" {...inPlace}>
          <stop className="ts-deep" />
          <stop className="ts-shade" offset="1" />
        </linearGradient>
        <linearGradient id={`${id}pane`} x1="0" y1="15.5" x2="0" y2="28.5" {...inPlace}>
          <stop className="ts-lit" />
          <stop className="ts-warm" offset="1" />
        </linearGradient>
        <radialGradient id={`${id}spill`}>
          <stop className="ts-lit" stopOpacity="0.55" />
          <stop className="ts-lit" offset="1" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}lamp`}>
          <stop stopColor="white" />
          <stop className="ts-glow" offset="0.5" />
          <stop className="ts-glow" offset="1" stopOpacity="0" />
        </radialGradient>
        <clipPath id={`${id}inside`}>
          <path d={STONE} />
        </clipPath>
        <clipPath id={`${id}window`}>
          <path d={WINDOW} />
        </clipPath>
      </defs>
      <path d={STONE} fill={url('stone')} />
      <g clipPath={url('inside')}>
        <path d={STONE} fill="none" stroke={url('edge')} strokeWidth="1.5" />
        <g className="ts-eyes">
          {[0, 14.2].map((x) => (
            <g key={x} transform={`translate(${x})`}>
              <ellipse
                className="ts-light"
                cx="14.9"
                cy="28.5"
                rx="7.6"
                ry="6.5"
                fill={url('spill')}
              />
              <path d={WALL} fill={url('wall')} />
              <g className="ts-light" clipPath={url('window')}>
                <g className="ts-pane">
                  <path d={WINDOW} fill={url('pane')} />
                  <ellipse
                    className="ts-lamp"
                    cx="14.9"
                    cy="23.3"
                    rx="5"
                    ry="5.5"
                    fill={url('lamp')}
                  />
                </g>
              </g>
            </g>
          ))}
        </g>
      </g>
    </svg>
  );
};
