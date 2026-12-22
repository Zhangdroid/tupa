import { type ReactNode, useEffect, useRef, useSyncExternalStore } from 'react';
import { onSchemeChange, prefersDark, setPhoto, startStage } from '../engine/stage';
import type { PhotoShade } from '../engine/glass';
import { useBrowserLayoutEffect } from '../hooks';

export interface StageProps {
  /** The page. Glass can refract everything in here. */
  children: ReactNode;
  /** The toolbar, which floats above the page. */
  dock?: ReactNode;
  /** Shown behind the page instead of the plain page color. */
  photo?: HTMLCanvasElement | ImageBitmap | null;
  /** For words that lie on the photo itself. */
  shade?: PhotoShade | undefined;
  className?: string;
}

/**
 * Draws all glass on the page. Put one around the routes of an app, directly inside the body, and
 * keep it mounted. Controls inside it can come and go.
 */
export const Stage = ({ children, dock, photo = null, shade, className = '' }: StageProps) => {
  const main = useRef<HTMLElement>(null);
  const under = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const top = useRef<HTMLCanvasElement>(null);
  const { from, strength } = shade ?? {};
  useBrowserLayoutEffect(
    () =>
      setPhoto(
        photo,
        from === undefined || strength === undefined ? undefined : { from, strength },
      ),
    [photo, from, strength],
  );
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
