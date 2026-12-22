import { type CSSProperties, type ReactNode, useEffect, useRef, useSyncExternalStore } from 'react';
import {
  onSchemeChange,
  prefersDark,
  setNight,
  setPhoto,
  shadeOf,
  startStage,
} from '../engine/stage';
import { dusk, type PhotoShade } from '../engine/glass';
import { calm } from '../engine/motion';
import { useBrowserLayoutEffect } from '../hooks';

export interface StageProps {
  /** The page. Glass can refract everything in here. */
  children: ReactNode;
  /** The toolbar, which floats above the page. */
  dock?: ReactNode;
  /** Shown behind the page instead of the plain page color. */
  photo?: HTMLCanvasElement | null;
  /**
   * For words that lie on the photo itself. Set it as soon as the photo is on its way, because a
   * change of the page shows only what is there when it begins.
   */
  shade?: PhotoShade | undefined;
  /** The page is dark, because it stands on a photo. Set it as soon as the photo is on its way. */
  night?: boolean;
  className?: string;
}

/** How long one photo takes to become another, in milliseconds. */
const PHOTO_FADE = 520;
const changingPage = () =>
  CSS.supports('selector(:active-view-transition)') &&
  document.documentElement.matches(':active-view-transition');

/**
 * Draws all glass on the page. Put one around the routes of an app, directly inside the body, and
 * keep it mounted. Controls inside it can come and go.
 */
export const Stage = ({
  children,
  dock,
  photo = null,
  shade,
  night = false,
  className = '',
}: StageProps) => {
  const main = useRef<HTMLElement>(null);
  const under = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const top = useRef<HTMLCanvasElement>(null);
  const behind = useRef<HTMLDivElement>(null);
  usePrefersDark();
  const veil = useRef<HTMLElement>(null);
  const { from, strength, still } = shade ?? {};
  const tone = (photo || shade) && shadeOf(shade);
  const shadeRef = useRef<HTMLDivElement>(null);
  useBrowserLayoutEffect(() => {
    setNight(night);
    return () => setNight(false);
  }, [night]);
  useBrowserLayoutEffect(
    () =>
      setPhoto(
        photo,
        !photo || from === undefined || strength === undefined
          ? undefined
          : { from, strength, still },
      ),
    [photo, from, strength, still],
  );
  // The photo stays on the screen by itself, so the page can scroll without a new frame from us.
  useBrowserLayoutEffect(() => {
    const frame = behind.current!;
    if (!photo) return frame.replaceChildren();
    if (frame.lastChild === photo) return;
    const before = frame.childElementCount > 0;
    frame.append(photo);
    // A page change brings its first photo along. One that loads later fades in.
    if (!before && changingPage()) return;
    const fade = photo.animate([{ opacity: 0 }, { opacity: 1 }], calm() ? 1 : PHOTO_FADE);
    fade.onfinish = () => {
      while (frame.firstChild && frame.lastChild === photo && frame.firstChild !== photo)
        frame.firstChild.remove();
    };
  }, [photo]);
  // Only a layer of its own changes, so a frame too late cannot be seen.
  const shaded = Boolean(tone);
  useBrowserLayoutEffect(() => {
    // A page change fades it in together with the photo.
    if (!shaded || changingPage()) return;
    shadeRef.current!.animate([{ opacity: 0 }, {}], calm() ? 1 : 300);
  }, [shaded]);
  useBrowserLayoutEffect(() => {
    if (!shaded) return;
    let before = dusk(scrollY, innerHeight, still);
    const darken = () => {
      const now = dusk(scrollY, innerHeight, still);
      const { style } = veil.current!;
      // Another page starts at its top at once, which a finger never does.
      if (Math.abs(now - before) > 0.4 && !calm())
        veil.current!.animate([{ opacity: before }, { opacity: now }], 300);
      style.opacity = String((before = now));
    };
    darken();
    addEventListener('scroll', darken, { passive: true });
    return () => removeEventListener('scroll', darken);
  }, [shaded, still]);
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
      <div ref={behind} className="t-photo" aria-hidden="true" />
      {tone && (
        <div
          ref={shadeRef}
          className="t-photo-shade"
          aria-hidden="true"
          style={{ '--from': `${tone.from}px`, '--strength': tone.strength } as CSSProperties}
        >
          <i />
          <i />
          <i ref={veil} />
        </div>
      )}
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
