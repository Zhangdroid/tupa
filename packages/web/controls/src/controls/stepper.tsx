import { useEffect, useRef } from 'react';
import { grow, materials } from '../engine/materials';
import { calm, clamp } from '../engine/motion';
import { draw, isVisible, pressOf, shapeOf } from '../engine/stage';
import { useBrowserLayoutEffect, useControlled, useSpring } from '../hooks';
import { Icon } from '../icon';

/** A number that changes digit by digit. Only the digits that differ move. */
export const RollingNumber = ({
  value,
  format = String,
}: {
  value: number;
  /** Writes the number, such as with commas. */
  format?: (value: number) => string;
}) => {
  const root = useRef<HTMLSpanElement>(null);
  const previous = useRef(value);
  const text = format(value);
  const written = useRef(text);
  useBrowserLayoutEffect(() => {
    const old = previous.current;
    const last = written.current;
    previous.current = value;
    written.current = text;
    if (old === value || calm() || !root.current) return;
    const before = last.padStart(text.length, ' ').slice(-text.length);
    const sign = value > old ? 1 : -1;
    [...root.current.children].forEach((cell, index) => {
      const digit = cell.firstElementChild;
      if (!digit || before[index] === text[index]) return;
      cell.querySelectorAll('em').forEach((leftover) => leftover.remove());
      const leaving = document.createElement('em');
      leaving.setAttribute('aria-hidden', 'true');
      leaving.textContent = before[index] ?? '';
      cell.append(leaving);
      digit.animate(
        [
          { transform: `translateY(${sign * 70}%)`, opacity: 0, filter: 'blur(4px)' },
          { transform: 'none', opacity: 1, filter: 'blur(0)' },
        ],
        { duration: 380, easing: 'cubic-bezier(.3,1.35,.5,1)' },
      );
      // Clear the old digit before the incoming one settles in its place.
      leaving.animate(
        [
          { opacity: 1 },
          { transform: `translateY(${-sign * 100}%)`, opacity: 0, filter: 'blur(4px)' },
        ],
        { duration: 150, easing: 'ease-out', fill: 'forwards' },
      ).onfinish = () => leaving.remove();
    });
  }, [text, value]);
  return (
    <span ref={root} className="t-roll">
      {text.split('').map((digit, index) => (
        // Counted from the right, so the ones stay the ones when the number gets longer.
        <span key={text.length - index}>
          <span>{digit}</span>
        </span>
      ))}
    </span>
  );
};

export interface StepperProps {
  value?: number;
  defaultValue?: number;
  min?: number;
  max?: number;
  onValueChange?: (value: number) => void;
  /** What the number counts, and names for the two buttons. */
  labels: { value: string; less: string; more: string };
}

/** A stepper. The pressed drop leans toward the number and merges with it. */
export const Stepper = ({
  value: given,
  defaultValue,
  min = 0,
  max = Infinity,
  onValueChange,
  labels,
}: StepperProps) => {
  const [value, setValue] = useControlled(given, defaultValue ?? min, onValueChange);
  const minusRef = useRef<HTMLButtonElement>(null);
  const plusRef = useRef<HTMLButtonElement>(null);
  const countRef = useRef<HTMLSpanElement>(null);
  const bridge = useSpring(0, 'morph');
  const push = useSpring(0, 'morph');
  const change = (by: number) => {
    setValue(clamp(value + by, min, max));
    bridge.kick(9);
    push.kick(by * 150);
  };
  useEffect(() => {
    const minus = minusRef.current!;
    const plus = plusRef.current!;
    const count = countRef.current!;
    return draw(count, () => {
      const left = shapeOf(minus);
      if (!isVisible(left)) return null;
      const middle = shapeOf(count);
      const right = shapeOf(plus);
      const pressLeft = pressOf(minus).press.x;
      const pressRight = pressOf(plus).press.x;
      const lean = clamp(push.x, -9, 9);
      middle[0] += Math.min(0, lean);
      middle[2] += Math.abs(lean);
      left[0] += pressLeft * 5;
      right[0] -= pressRight * 5;
      return {
        ...materials.button(),
        s: [middle, grow(left, pressLeft * 2.5), grow(right, pressRight * 2.5)],
        k: 20 + 26 * clamp(Math.max(pressLeft, pressRight, bridge.x)),
        glow: clamp(Math.max(pressOf(minus).glow.x, pressOf(plus).glow.x)),
      };
    });
  }, [bridge, push]);
  return (
    <div className="t-stepper" role="group" aria-label={labels.value}>
      <button
        ref={minusRef}
        type="button"
        className="t-button t-icon-only"
        aria-label={labels.less}
        disabled={value <= min}
        onClick={() => change(-1)}
      >
        <span className="t-label">
          <Icon name="minus" />
        </span>
      </button>
      <span ref={countRef} className="t-count t-value t-num" aria-live="polite">
        <RollingNumber value={value} />
      </span>
      <button
        ref={plusRef}
        type="button"
        className="t-button t-icon-only"
        aria-label={labels.more}
        disabled={value >= max}
        onClick={() => change(1)}
      >
        <span className="t-label">
          <Icon name="plus" />
        </span>
      </button>
    </div>
  );
};
