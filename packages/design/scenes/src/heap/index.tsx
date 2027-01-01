import { useEffect, useEffectEvent, useRef } from 'react';
import { systemIsDark } from '../dark';
import { HeapPicture } from './picture';
import { reachOf } from './shape';

/**
 * A stone arch that holds a heap of light. Each grain in it is an equal share of the whole, so the
 * picture is a true measure. Its box is the opening of the arch and stands on the ground. The stone
 * reaches a little beyond it on three sides. Decoration for screen readers: say the numbers in words.
 */
export function Heap({
  real,
  shown = real,
  lit = true,
  onGrains,
  className,
}: {
  /** The share that is taken, from 0 to 1. */
  real: number;
  /** The share that the heap shows while someone tries out more. */
  shown?: number;
  /** Off when nobody can reach what is kept there. */
  lit?: boolean;
  /** Receives how many grains fit into the arch. */
  onGrains?: (count: number) => void;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const picture = useRef<HeapPicture>(undefined);
  const counted = useEffectEvent((count: number) => onGrains?.(count));
  useEffect(() => {
    // A lost WebGL context cannot be used again, so every mount gets a new canvas.
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;pointer-events:none';
    const element = box.current!;
    element.append(canvas);
    let current: HeapPicture;
    try {
      current = new HeapPicture(canvas, systemIsDark, counted);
    } catch {
      canvas.remove();
      return;
    }
    picture.current = current;
    let planned = '';
    let waiting: ReturnType<typeof setTimeout> | undefined;
    const place = () => {
      const { clientWidth: width, clientHeight: height } = element;
      if (!width || !height || planned === `${width} ${height}`) return;
      planned = `${width} ${height}`;
      const { wall, fade } = reachOf(width);
      const around = Math.ceil(wall + fade);
      const style = { left: -around, top: -around, width: width + 2 * around };
      for (const [name, value] of Object.entries({ ...style, height: height + around }))
        canvas.style.setProperty(name, `${value}px`);
      current.layout({ x: around, y: around, width, height });
    };
    // Placing the grains is work, so while a window is being resized it waits for the end.
    const size = new ResizeObserver(() => {
      clearTimeout(waiting);
      if (planned) waiting = setTimeout(place, 160);
      else place();
    });
    size.observe(element);
    const listening = new AbortController();
    const options = { signal: listening.signal, passive: true };
    const part = ({ clientX, clientY }: PointerEvent) => current.part({ x: clientX, y: clientY });
    const leave = () => current.part();
    addEventListener('pointermove', part, options);
    addEventListener('pointerdown', part, options);
    document.documentElement.addEventListener('pointerleave', leave, options);
    for (const type of ['pointerup', 'pointercancel'] as const)
      addEventListener(type, (event) => event.pointerType !== 'mouse' && leave(), options);
    return () => {
      listening.abort();
      clearTimeout(waiting);
      size.disconnect();
      current.dispose();
      canvas.remove();
      picture.current = undefined;
    };
  }, []);
  useEffect(() => picture.current?.set(real, shown, lit), [real, shown, lit]);
  return (
    <div ref={box} className={className} style={{ position: 'relative' }} aria-hidden="true" />
  );
}
