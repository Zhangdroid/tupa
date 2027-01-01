import { useEffect, useRef, type ComponentPropsWithRef, type CSSProperties } from 'react';
import { leanTo } from '../engine/lean';
import { Icon, type IconName } from '../icon';

/** Joints of a stone wall. Some are missing, so it reads as a drawing and not as a grid. */
const joints = (() => {
  const row = 26;
  const brick = 92;
  let path = '';
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 16; x++) {
      const left = x * brick + (y % 2 ? brick / 2 : 0);
      const seed = (x * 7 + y * 11) % 10;
      if (seed > 1) path += `M${left} ${y * row}v${row}`;
      if (seed > 3) path += `M${left} ${(y + 1) * row}h${brick}`;
    }
  }
  return path;
})();

/** The light on the ground. It leans towards a mouse that comes near. */
const Light = () => {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => leanTo(ref.current!), []);
  return <i ref={ref} />;
};

export interface GroundProps {
  /** Where the light of the picture falls, such as `28%`. Without it the ground stays dark. */
  light?: string;
  /** Draws the stones under the line. Use them once on a page, above the footer. */
  stones?: boolean;
  className?: string;
}

/** The line that a page or picture stands on. This is the only line decoration in Tupa. */
export const Ground = ({ light, stones = false, className = '' }: GroundProps) => (
  <div
    className={`t-ground ${className}`.trim()}
    style={light ? ({ '--t-light-at': light } as CSSProperties) : undefined}
    aria-hidden="true"
  >
    {stones && (
      <svg viewBox="0 0 1440 104" preserveAspectRatio="xMidYMin slice">
        <path d={joints} />
      </svg>
    )}
    {light && <Light />}
  </div>
);

export interface NicheProps {
  icon: IconName;
  /** On for the one thing that is chosen or open. Leave the others dark. */
  lit?: boolean;
  className?: string;
}

/** An arched opening that holds an icon. The light is on in the one that is chosen. */
export const Niche = ({ icon, lit = false, className = '' }: NicheProps) => (
  <span className={`t-niche ${className}`.trim()} data-lit={lit ? '' : undefined}>
    <Icon name={icon} />
  </span>
);

/** Steps in a fixed order, joined by a dotted path. Each child is an `li` that starts with a `Niche`. */
export const Trail = ({ className = '', ...props }: ComponentPropsWithRef<'ol'>) => (
  <ol {...props} className={`t-trail ${className}`.trim()} />
);
