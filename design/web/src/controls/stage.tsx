import { type ReactNode, useEffect, useRef, useSyncExternalStore } from 'react';
import {
  type BackdropName,
  onSchemeChange,
  prefersDark,
  setBackdrop,
  startStage,
} from '../engine/stage';
import { useBrowserLayoutEffect } from '../hooks';

export interface StageProps {
  /** The page. Glass can refract everything in here. */
  children: ReactNode;
  /** The toolbar, which floats above the page. */
  dock?: ReactNode;
  backdrop?: BackdropName;
  /** Replaces the backdrop. */
  photo?: HTMLCanvasElement | ImageBitmap | null;
  className?: string;
}

/**
 * Draws all glass on the page. Put one around the routes of an app, directly inside the body, and
 * keep it mounted. Controls inside it can come and go.
 */
export const Stage = ({
  children,
  dock,
  backdrop = 'mist',
  photo = null,
  className = '',
}: StageProps) => {
  const main = useRef<HTMLElement>(null);
  const under = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const top = useRef<HTMLCanvasElement>(null);
  useBrowserLayoutEffect(() => setBackdrop(backdrop, photo), [backdrop, photo]);
  useEffect(
    () =>
      startStage(main.current!, {
        under: under.current!,
        over: over.current!,
        top: top.current!,
      }),
    [],
  );
  return (
    <>
      <div className="t-glass-under" aria-hidden="true">
        <canvas ref={under} className="t-canvas" />
      </div>
      <main ref={main} className={`t-main ${className}`.trim()}>
        {children}
      </main>
      <div className="t-glass-over" aria-hidden="true">
        <canvas ref={over} />
      </div>
      {dock}
      <canvas ref={top} className="t-glass-top" aria-hidden="true" />
    </>
  );
};

/** Whether the page is dark now. The server assumes light. */
export const usePrefersDark = () => useSyncExternalStore(onSchemeChange, prefersDark, () => false);
