import { useRef } from 'react';

/** A row or list of choices with the keyboard behavior of radio buttons. */
export const Radios = ({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: readonly { name: string; note?: string }[];
  value: number;
  onChange: (index: number) => void;
  className: string;
}) => {
  const box = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={box}
      className={className}
      role="radiogroup"
      aria-label={label}
      onKeyDown={(event) => {
        const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
        if (!by) return;
        event.preventDefault();
        const next = (value + by + options.length) % options.length;
        onChange(next);
        box.current?.querySelectorAll('button')[next]?.focus();
      }}
    >
      {options.map((option, i) => (
        <button
          key={option.name}
          role="radio"
          aria-checked={i === value}
          tabIndex={i === value ? 0 : -1}
          onClick={() => onChange(i)}
        >
          <b>{option.name}</b>
          {option.note && <span>{option.note}</span>}
        </button>
      ))}
    </div>
  );
};
