import { usesFahrenheit } from '@tupa/account/preferences';
import { animationsIn } from '@tupa/controls';
import type { WeatherCondition } from '@tupa/schemas/world';
import { useEffect, useRef, type CSSProperties } from 'react';
import { useRegion, withRegion } from '../../core/i18n';
import { keyframes, moves, type Move } from './moves';

export { DaySky } from './day-sky';
export { useSettling } from './settle';

export type { Move };

/** The element moves once now, and again whenever this is called. */
function useReplay<T extends HTMLElement>() {
  const element = useRef<T>(null);
  const replay = () => {
    for (const animation of element.current ? animationsIn(element.current) : []) {
      if (animation instanceof CSSTransition || animation.playState === 'running') continue;
      animation.cancel();
      animation.play();
    }
  };
  return { element, replay };
}

/**
 * An emoji with a small life of its own. It moves once when it appears, and again when someone
 * points at it or touches it. It is a detail in a sentence, never a button or an icon.
 */
export function Living({ emoji, move, label }: { emoji: string; move: Move; label?: string }) {
  const { element, replay } = useReplay<HTMLSpanElement>();
  useSway(element, move === 'wave', replay);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const { time, wait } = moves[move];
    const motion = element.current!.firstElementChild!.animate(keyframes(move), {
      duration: time,
      delay: wait,
    });
    return () => motion.cancel();
  }, [element, move]);
  return (
    <span
      ref={element}
      className="a-living"
      data-move={move}
      onPointerEnter={replay}
      onPointerDown={replay}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <span>{emoji}</span>
      {(move === 'rain' || move === 'snow') && (
        <i>
          <b />
          <b />
          <b />
        </i>
      )}
    </span>
  );
}

/** The hand follows the page as it scrolls and the phone as it tilts. A quick turn makes it wave. */
function useSway(element: React.RefObject<HTMLElement | null>, on: boolean, wave: () => void) {
  useEffect(() => {
    if (!on || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let rest = 0;
    const lean = (degrees: number) => {
      const angle = Math.max(-24, Math.min(24, degrees));
      element.current?.style.setProperty('--sway', `${angle.toFixed(1)}deg`);
      clearTimeout(rest);
      rest = window.setTimeout(() => element.current?.style.setProperty('--sway', '0deg'), 160);
    };
    let last = scrollY;
    const scroll = () => {
      lean((scrollY - last) * 0.9);
      last = scrollY;
    };
    let turned = 0;
    let before: number | null = null;
    const tilt = ({ gamma }: DeviceOrientationEvent) => {
      if (gamma === null) return;
      if (before !== null) {
        const change = gamma - before;
        if (Math.abs(change) > 0.4) lean(change * 6);
        if (Math.abs(change) > 5 && performance.now() - turned > 1500) {
          turned = performance.now();
          wave();
        }
      }
      before = gamma;
    };
    addEventListener('scroll', scroll, { passive: true });
    addEventListener('deviceorientation', tilt);
    return () => {
      clearTimeout(rest);
      removeEventListener('scroll', scroll);
      removeEventListener('deviceorientation', tilt);
    };
  }, [element, on]);
}

/** From -1, freezing, to 1, very hot. From 18 to 25 degrees is neither. */
export function warmth(celsius: number) {
  if (celsius < 18) return -Math.min(1, (18 - celsius) / 16);
  if (celsius >= 26) return Math.min(1, (celsius - 22) / 10);
  return 0;
}

/** In the unit that the person chose, or the one of their region. */
export function degreesText(celsius: number, locale = withRegion(navigator.language)) {
  const value = usesFahrenheit(locale) ? (celsius * 9) / 5 + 32 : celsius;
  // A minus sign, and no minus zero.
  return `${Math.round(value) + 0}°`.replace('-', '−');
}

/** A temperature whose color says how it feels. Frost falls from it, or heat rises. */
export function Degrees({ celsius }: { celsius: number }) {
  const { element, replay } = useReplay<HTMLSpanElement>();
  const region = useRegion();
  const feel = warmth(celsius);
  return (
    <span
      ref={element}
      className="a-degrees"
      style={{ '--feel': `${Math.round(Math.abs(feel) * 100)}%` } as CSSProperties}
      data-feel={feel < 0 ? 'cool' : feel > 0 ? 'warm' : undefined}
      onPointerEnter={replay}
      onPointerDown={replay}
    >
      {degreesText(celsius, region)}
      {(celsius <= 4 || celsius >= 30) && (
        <i aria-hidden="true" data-air={celsius <= 4 ? 'frost' : 'heat'}>
          <b />
          <b />
          <b />
          <b />
        </i>
      )}
    </span>
  );
}

/** The sky as an emoji, and how it moves. */
export function skyOf(condition: WeatherCondition | undefined, daylight: boolean) {
  const skies: Record<WeatherCondition, [string, Move]> = {
    clear: daylight ? ['☀️', 'spin'] : ['🌙', 'glint'],
    'partly-cloudy': daylight ? ['🌤️', 'drift'] : ['☁️', 'drift'],
    cloudy: ['☁️', 'drift'],
    fog: ['☁️', 'drift'],
    drizzle: ['🌦️', 'rain'],
    rain: ['🌧️', 'rain'],
    snow: ['❄️', 'snow'],
    thunder: ['⛈️', 'rain'],
  };
  const [emoji, move] = skies[condition ?? 'clear'];
  return { emoji, move };
}
