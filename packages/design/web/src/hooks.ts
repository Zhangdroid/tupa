import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Spring, type SpringConfig } from './engine/motion';
import { addGlass, type GlassKind } from './engine/stage';

/** Layout effects do nothing on the server, where React warns about them in older versions. */
export const useBrowserLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

/** The latest value, for code that runs outside React's render, such as the frame loop. */
export const useLatest = <T>(value: T): RefObject<T> => {
  const ref = useRef(value);
  useBrowserLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
};

/** A spring that lives as long as the component. */
export const useSpring = (value: number, config: SpringConfig) =>
  useState(() => new Spring(value, config))[0];

/** Draws glass behind the element. */
export const useGlass = (ref: RefObject<HTMLElement | null>, kind: GlassKind | undefined) => {
  useBrowserLayoutEffect(() => {
    if (ref.current && kind) return addGlass(ref.current, kind);
    return undefined;
  }, [ref, kind]);
};

/** State that the parent controls when it passes `value`, and the component keeps otherwise. */
export const useControlled = <T>(
  value: T | undefined,
  initial: T,
  onChange: ((value: T) => void) | undefined,
): [T, (next: T) => void] => {
  const [own, setOwn] = useState(initial);
  return [
    value === undefined ? own : value,
    (next) => {
      if (value === undefined) setOwn(next);
      onChange?.(next);
    },
  ];
};
