import { type ComponentPropsWithoutRef, type CSSProperties, useEffect, useRef } from 'react';
import { colors, grow, materials } from '../engine/materials';
import { calm, clamp } from '../engine/motion';
import { draw, isVisible, now, onFrame, shapeOf } from '../engine/stage';
import { useControlled, useSpring } from '../hooks';

const THUMB_INSET = 25;

export interface SliderProps extends Omit<
  ComponentPropsWithoutRef<'input'>,
  'value' | 'defaultValue' | 'onChange' | 'type' | 'min' | 'max'
> {
  'aria-label': string;
  value?: number;
  defaultValue?: number;
  min?: number;
  max?: number;
  onValueChange?: (value: number) => void;
  /** The value as a screen reader should say it. */
  format?: (value: number) => string;
}

/** A slider filled with liquid that settles after a fast drag. It is a native range input. */
export const Slider = ({
  value: given,
  defaultValue,
  min = 0,
  max = 100,
  onValueChange,
  format = String,
  className = '',
  ...props
}: SliderProps) => {
  const [value, setValue] = useControlled(given, defaultValue ?? min, onValueChange);
  const fraction = (value - min) / (max - min);
  const tubeRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLElement>(null);
  const position = useSpring(fraction, 'drag');
  const wave = useSpring(0, 'slosh');
  const grip = useSpring(0, 'lift');
  useEffect(() => {
    position.to(fraction);
  }, [fraction, position]);
  useEffect(() => {
    const tube = tubeRef.current!;
    const thumb = thumbRef.current!;
    let lastSpeed = 0;
    const thumbX = () => THUMB_INSET + position.x * (tube.offsetWidth - 2 * THUMB_INSET);
    const stopFrame = onFrame(() => {
      const speed = position.v * tube.offsetWidth;
      if (!calm()) {
        wave.kick(clamp((speed - lastSpeed) * 0.55, -900, 900));
        wave.x = clamp(wave.x, -20, 20);
        lastSpeed = speed;
      }
      tube.style.setProperty('--f', `${thumbX() + 15}px`);
      thumb.style.transform =
        `translateX(${thumbX() - 1}px) scaleY(${1 + grip.x * 0.35}) ` +
        `rotate(${clamp(wave.x * -0.5, -9, 9)}deg)`;
    });
    const stopDraw = draw(tube, () => {
      const shape = shapeOf(tube);
      if (!isVisible(shape)) return null;
      return {
        ...materials.track(),
        s: [grow(shape, grip.x * 1.5)],
        lq: { x: shape[0] + thumbX() + 15, s: wave.x, p: now() * 4, c: colors.ink() },
      };
    });
    return () => {
      stopFrame();
      stopDraw();
    };
  }, [grip, position, wave]);
  return (
    <div className={`t-slider ${className}`}>
      <div
        ref={tubeRef}
        className="t-tube"
        style={{ '--f': `${fraction * 100}%` } as CSSProperties}
      />
      <i ref={thumbRef} className="t-thumb" />
      <input
        {...props}
        type="range"
        min={min}
        max={max}
        value={value}
        aria-valuetext={format(value)}
        onChange={(event) => setValue(event.target.valueAsNumber)}
        onPointerDown={() => grip.to(1)}
        onPointerUp={() => grip.to(0)}
        onPointerCancel={() => grip.to(0)}
      />
    </div>
  );
};

/** A progress bar with the same liquid. `value` goes from 0 to 1. Going back to 0 does not animate. */
export const Progress = ({
  value,
  'aria-label': label,
}: {
  value: number;
  'aria-label': string;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const level = useSpring(value, 'morph');
  useEffect(() => {
    if (value === 0) level.set(0);
    else level.to(value);
  }, [level, value]);
  useEffect(() => {
    const element = ref.current!;
    const stopFrame = onFrame(() => element.style.setProperty('--f', `${level.x * 100}%`));
    const stopDraw = draw(element, () => {
      const shape = shapeOf(element);
      if (!isVisible(shape)) return null;
      const edge = shape[0] + level.x * (shape[2] + 4);
      const tilt = clamp(level.v * 5, -9, 9);
      return {
        ...materials.track(),
        s: [shape],
        lq: { x: edge, s: tilt, p: now() * 4, c: colors.ink() },
      };
    });
    return () => {
      stopFrame();
      stopDraw();
    };
  }, [level]);
  return (
    <div
      ref={ref}
      className="t-progress"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
    />
  );
};
