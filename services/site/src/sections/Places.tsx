import { type IconName, Niche } from '@tupa/controls';
import type { HTMLAttributes, ReactNode } from 'react';

/** The places where Tupa can live, one of them with its light on. */
export const Places = ({
  of,
  icons,
  label,
  value,
  onChange,
  ...more
}: {
  of: { name: string; note: string; end?: ReactNode }[];
  icons: readonly IconName[];
  label: string;
  value: number;
  onChange: (place: number) => void;
} & Pick<HTMLAttributes<HTMLElement>, 'onPointerEnter' | 'onFocus'>) => (
  <div className="places" role="radiogroup" aria-label={label} {...more}>
    {of.map(({ name, note, end }, i) => (
      <label key={name} data-on={i === value || undefined}>
        <input type="radio" name="host" checked={i === value} onChange={() => onChange(i)} />
        <Niche icon={icons[i]!} lit={i === value} />
        <span>
          <b>{name}</b>
          <small>{note}</small>
        </span>
        {end}
      </label>
    ))}
  </div>
);
