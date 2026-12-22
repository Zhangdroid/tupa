import { icons } from '../../icons/generated/icons';

export { icons };
export type IconName = keyof typeof icons;

/** A thing is a dark shape with one lit opening. A control is a plain line. The grid is 24 by 24. */
export const Icon = ({ name, className = '' }: { name: IconName; className?: string }) => {
  const icon = icons[name];
  return (
    <svg className={`t-icon ${className}`.trim()} viewBox="0 0 24 24" aria-hidden="true">
      {'line' in icon ? (
        <path d={icon.line} />
      ) : (
        <>
          <path className="t-solid" d={icon.solid} />
          <path className="t-lit" d={icon.lit} />
        </>
      )}
    </svg>
  );
};
