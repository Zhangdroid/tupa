import { type ComponentPropsWithRef, type ReactNode, useEffect, useId, useRef } from 'react';
import { materials } from '../engine/materials';
import { smooth } from '../engine/motion';
import { draw, isVisible, shapeOf } from '../engine/stage';
import { useBrowserLayoutEffect, useControlled, useGlass, useSpring } from '../hooks';
import { Icon, type IconName } from '../icon';
import type { Choice } from './segmented';

const DOT = 12;

export interface CheckboxProps extends Omit<ComponentPropsWithRef<'input'>, 'type'> {
  onCheckedChange?: (checked: boolean) => void;
  /** Only a part of what it stands for is chosen. A press chooses all of it. */
  mixed?: boolean;
  /** Draws a line through the text once checked, for lists of things to do. */
  strike?: boolean;
}

/** A checkbox. The box fills and the tick is written in one motion. */
export const Checkbox = ({
  children,
  className = '',
  onCheckedChange,
  onChange,
  strike = false,
  mixed = false,
  ...props
}: CheckboxProps) => (
  <label className={`t-choice t-checkbox ${strike ? 't-strike' : ''} ${className}`}>
    <input
      {...props}
      type="checkbox"
      ref={(input) => {
        if (input) input.indeterminate = mixed;
      }}
      onChange={(event) => {
        onChange?.(event);
        onCheckedChange?.(event.target.checked);
      }}
    />
    <span className="t-box">
      <Icon name="check" />
    </span>
    <span className="t-text">{children}</span>
  </label>
);

export interface RadioGroupProps<T extends string> {
  items: readonly Choice<T>[];
  value?: T;
  defaultValue?: T;
  onValueChange?: (value: T) => void;
  'aria-label': string;
  /** Name of the form field. */
  name?: string;
  id?: string;
}

/** Radio buttons that share one dot, which flows to the new choice. */
export const RadioGroup = <T extends string>({
  items,
  value,
  defaultValue,
  onValueChange,
  name,
  ...props
}: RadioGroupProps<T>) => {
  const [selected, setSelected] = useControlled<T | undefined>(value, defaultValue, (next) => {
    if (next !== undefined) onValueChange?.(next);
  });
  const index = items.findIndex((item) => item.value === selected);
  const generated = useId();
  const root = useRef<HTMLDivElement>(null);
  const current = useRef(index);
  const top = useSpring(Math.max(0, index), 'lead');
  const bottom = useSpring(Math.max(0, index), 'lead');
  useEffect(() => {
    const before = current.current;
    current.current = index;
    if (index < 0 || index === before) return;
    if (before < 0) {
      top.set(index);
      bottom.set(index);
      return;
    }
    const down = index > before;
    bottom.to(index, down ? 'lead' : 'trail');
    top.to(index, down ? 'trail' : 'lead');
  }, [bottom, index, top]);
  useEffect(() => {
    const element = root.current!;
    return draw(element, () => {
      const [firstBox, secondBox] = element.querySelectorAll('.t-box');
      if (current.current < 0 || !firstBox) return null;
      const first = shapeOf(firstBox);
      if (!isVisible(first)) return null;
      const step = secondBox ? shapeOf(secondBox)[1] - first[1] : 0;
      const inset = (first[3] - DOT) / 2;
      const from = first[1] + inset + top.x * step;
      const to = first[1] + inset + DOT + bottom.x * step;
      const length = Math.max(to - from, DOT);
      const width = DOT * (1 - 0.45 * smooth(16, 90, length));
      const x = first[0] + first[2] / 2 - width / 2;
      return { ...materials.dot(), s: [[x, Math.min(from, to - DOT), width, length, DOT / 2]] };
    });
  }, [bottom, top]);
  return (
    <div ref={root} {...props} role="radiogroup" className="t-radio-group">
      {items.map((item) => (
        <label key={item.value} className="t-choice">
          <input
            type="radio"
            name={name ?? generated}
            value={item.value}
            checked={item.value === selected}
            onChange={() => setSelected(item.value)}
          />
          <span className="t-box" />
          <span className="t-text">{item.label}</span>
        </label>
      ))}
    </div>
  );
};

export interface IconChoiceProps<T extends string> {
  /** With an emoji the label is only read out. */
  items: readonly ({ value: T; label: string } & ({ icon: IconName } | { emoji: string }))[];
  value?: T;
  defaultValue?: T;
  onValueChange?: (value: T) => void;
  'aria-label': string;
  /** Name of the form field. */
  name?: string;
}

/**
 * One kind out of a few, each with its picture. Only the chosen one has its light on. Up to five
 * stand in one row, and six or more take two rows on a phone.
 */
export const IconChoice = <T extends string>({
  items,
  value,
  defaultValue,
  onValueChange,
  name,
  ...props
}: IconChoiceProps<T>) => {
  const [selected, setSelected] = useControlled<T | undefined>(value, defaultValue, (next) => {
    if (next !== undefined) onValueChange?.(next);
  });
  const generated = useId();
  const root = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLElement>(null);
  const index = items.findIndex((item) => item.value === selected);
  const count = items.length;
  useBrowserLayoutEffect(() => {
    const element = root.current!;
    const place = () => {
      const { style, offsetLeft, offsetTop } = mark.current!;
      const chosen = element.querySelectorAll<HTMLElement>('label')[index];
      element.toggleAttribute('data-placed', Boolean(chosen));
      if (!chosen) return;
      const left = chosen.offsetLeft;
      const top = chosen.offsetTop;
      // The edge in front arrives first and the one behind follows.
      style.setProperty('--x', left < offsetLeft ? '0' : '1');
      style.setProperty('--y', top < offsetTop ? '0' : '1');
      style.left = `${left}px`;
      style.top = `${top}px`;
      style.right = `${element.clientWidth - left - chosen.offsetWidth}px`;
      style.bottom = `${element.clientHeight - top - chosen.offsetHeight}px`;
    };
    place();
    const resize = new ResizeObserver(place);
    resize.observe(element);
    return () => resize.disconnect();
  }, [index, count]);
  return (
    <div
      {...props}
      className="t-icon-choice"
      role="radiogroup"
      data-emoji={items.some((item) => 'emoji' in item) ? '' : undefined}
    >
      <div
        ref={root}
        style={{ '--n': count, '--narrow': count > 5 ? Math.ceil(count / 2) : count } as object}
      >
        <i ref={mark} />
        {items.map((item) => (
          <label key={item.value}>
            <input
              type="radio"
              name={name ?? generated}
              value={item.value}
              checked={item.value === selected}
              onChange={() => setSelected(item.value)}
              aria-label={'emoji' in item ? item.label : undefined}
            />
            {'icon' in item && <Icon name={item.icon} />}
            <span>{'emoji' in item ? item.emoji : item.label}</span>
          </label>
        ))}
      </div>
    </div>
  );
};

export interface ChipProps {
  children: ReactNode;
  /** Stands before the text in place of the tick. */
  icon?: IconName;
  pressed?: boolean;
  defaultPressed?: boolean;
  onPressedChange?: (pressed: boolean) => void;
}

/** A toggle tag. Its width stays the same, so a selection never reflows the row. */
export const Chip = ({
  children,
  icon,
  pressed,
  defaultPressed = false,
  onPressedChange,
}: ChipProps) => {
  const [on, setOn] = useControlled(pressed, defaultPressed, onPressedChange);
  const ref = useRef<HTMLButtonElement>(null);
  useGlass(ref, on ? 'primary' : 'button');
  return (
    <button
      ref={ref}
      type="button"
      className="t-chip"
      data-icon={icon ? '' : undefined}
      aria-pressed={on}
      onClick={() => setOn(!on)}
    >
      {icon ? (
        <Icon name={icon} />
      ) : (
        <span className="t-tick">
          <Icon name="check" />
        </span>
      )}
      <span className="t-chip-text">{children}</span>
    </button>
  );
};
