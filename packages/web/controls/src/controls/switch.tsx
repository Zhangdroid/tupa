import { type ComponentPropsWithoutRef, type ReactNode, useEffect, useId, useRef } from 'react';
import { colors, lens, materials, type Rgb } from '../engine/materials';
import { calm, clamp, mix } from '../engine/motion';
import { draw, drawLens, isVisible, now, shapeOf } from '../engine/stage';
import { useControlled, useLatest, useSpring } from '../hooks';

const THUMB = 34;

export interface SwitchProps extends Omit<
  ComponentPropsWithoutRef<'button'>,
  'onChange' | 'role' | 'type'
> {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
}

/** A switch. Liquid flows in and pushes the thumb across. The thumb can also be dragged. */
export const Switch = ({
  checked,
  defaultChecked = false,
  onCheckedChange,
  className = '',
  ...props
}: SwitchProps) => {
  const [on, setOn] = useControlled(checked, defaultChecked, onCheckedChange);
  const ref = useRef<HTMLButtonElement>(null);
  const left = useSpring(+on, 'lead');
  const right = useSpring(+on, 'lead');
  const fill = useSpring(+on, 'morph');
  const lifted = useSpring(0, 'lift');
  const state = useLatest({ on, setOn });
  const settle = (value: boolean) => {
    right.to(+value, value ? 'lead' : 'trail');
    left.to(+value, value ? 'trail' : 'lead');
    fill.to(+value, 'morph');
  };
  const settleLatest = useLatest(settle);
  useEffect(() => settleLatest.current(on), [on, settleLatest]);

  useEffect(() => {
    const element = ref.current!;
    const controller = new AbortController();
    const { signal } = controller;
    let startX: number | null = null;
    let dragged = false;
    const timers = new Set<number>();
    const later = (callback: () => void, ms: number) => {
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        callback();
      }, ms);
      timers.add(timer);
    };
    const set = (value: boolean) => {
      if (value !== state.current.on) state.current.setOn(value);
      // By then the parent has rendered. The thumb goes back if it did not accept the change.
      later(() => settleLatest.current(state.current.on), 0);
    };
    element.addEventListener(
      'pointerdown',
      (event) => {
        if (element.disabled) return;
        startX = event.clientX;
        dragged = false;
        lifted.to(1);
        element.setPointerCapture(event.pointerId);
      },
      { signal },
    );
    element.addEventListener(
      'pointermove',
      (event) => {
        if (startX == null) return;
        if (Math.abs(event.clientX - startX) > 6) dragged = true;
        if (!dragged) return;
        const box = element.getBoundingClientRect();
        const position = clamp((event.clientX - box.left - THUMB / 2) / (box.width - THUMB));
        for (const spring of [left, right, fill]) spring.to(position, 'drag');
      },
      { signal },
    );
    const release = () => {
      if (startX == null) return;
      startX = null;
      if (dragged) set(right.target > 0.5);
      later(() => lifted.to(0), dragged ? 60 : 200);
    };
    element.addEventListener('pointerup', release, { signal });
    element.addEventListener('pointercancel', release, { signal });
    element.addEventListener(
      'click',
      () => {
        if (dragged) {
          dragged = false;
          return;
        }
        if (!calm()) lifted.to(1);
        set(!state.current.on);
        later(() => {
          if (startX == null) lifted.to(0);
        }, 200);
      },
      { signal },
    );

    const stopDraw = draw(element, () => {
      const shape = shapeOf(element);
      if (!isVisible(shape)) return null;
      const edge = shape[0] - 14 + fill.x * (shape[2] + 28);
      const tilt = clamp(fill.v * 1.6, -14, 14);
      return {
        ...materials.track(),
        s: [shape],
        lq: { x: edge, s: tilt, p: now() * 5, c: colors.accent() },
      };
    });
    const stopLens = drawLens(element, () => {
      const [x, y, width, height] = shapeOf(element);
      const travel = width - THUMB - 8;
      const from = x + 4 + left.x * travel;
      const to = x + 4 + THUMB + right.x * travel;
      const amount = clamp(fill.x);
      const off = colors.warmWhite();
      const accent = colors.onAccent();
      const blend = (i: 0 | 1 | 2) => mix(off[i], accent[i], amount);
      const color: Rgb = [blend(0), blend(1), blend(2)];
      return lens(
        [Math.min(from, to - 20), y + 4, Math.max(20, to - from), height - 8, (height - 8) / 2],
        lifted.x,
        { out: 6, color, opacity: 0.97, bz: 15, h: 20, mag: 0.05 },
      );
    });
    return () => {
      for (const timer of timers) clearTimeout(timer);
      controller.abort();
      stopDraw();
      stopLens();
    };
  }, [fill, left, lifted, right, settleLatest, state]);
  return (
    <button
      ref={ref}
      {...props}
      type="button"
      role="switch"
      aria-checked={on}
      className={`t-switch ${className}`}
    />
  );
};

export interface SwitchRowProps extends SwitchProps {
  children: ReactNode;
}

/** A line of text with a switch at its end. */
export const SwitchRow = ({ children, ...props }: SwitchRowProps) => {
  const id = useId();
  return (
    <div className="t-row">
      <span id={id}>{children}</span>
      <Switch {...props} aria-labelledby={id} />
    </div>
  );
};
