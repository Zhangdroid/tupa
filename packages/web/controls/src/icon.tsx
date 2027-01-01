import { useLayoutEffect } from 'react';
import { gloss, icons } from '../../../shared/design/icons/generated/icons';

export { icons };
export type IconName = keyof typeof icons;

type Stops = readonly (readonly [number, string, number])[];
/** From the upper right, as in our pictures. */
const across = [16, 2, 8, 22] as const;
/** Everything is clipped here. What is outside of a moved shape is the edge of the glass. */
const around = 'M-9-9H33V33H-9Z';

/** The gradient of a glass icon behind a `fill` such as `url(#t-glow-pin)`. */
const gradientOf = (id: string) => {
  const [, kind, name] = /^t-([a-z]+)-?(.*)$/.exec(id)! as unknown as [string, string, IconName];
  const stops: Stops = gloss[kind as 'body' | 'near' | 'far' | 'glow' | 'lamp'];
  const icon = icons[name];
  if (!icon || !('lamp' in icon)) return { stops, across };
  const [x, y, half] = icon.lamp;
  return kind === 'glow'
    ? { stops, circle: [x, y, half + gloss.reach] as const }
    : { stops, circle: [x + half * 0.1, y - half * 0.2, half * 1.5] as const };
};

/** Paints one part of a glass icon on a canvas that is scaled to its 24 by 24 grid. */
export const paintGloss = (context: CanvasRenderingContext2D, path: SVGPathElement) => {
  const { stops, across, circle } = gradientOf(/#([\w-]+)/.exec(path.getAttribute('fill')!)![1]!);
  const gradient = circle
    ? context.createRadialGradient(circle[0], circle[1], 0, ...circle)
    : context.createLinearGradient(...across);
  for (const [place, color, opacity] of stops)
    gradient.addColorStop(
      place,
      color +
        Math.round(opacity * 255)
          .toString(16)
          .padStart(2, '0'),
    );
  context.save();
  const [x = 0, y = 0] = path.dataset.by?.split(' ').map(Number) ?? [];
  const shape = new Path2D(path.getAttribute('d')!);
  if (path.dataset.by) {
    context.clip(new Path2D(icons[path.dataset.of as 'pin'].solid));
    context.translate(x, y);
  }
  context.fillStyle = gradient;
  context.fill(shape, 'evenodd');
  context.restore();
};

const svg = 'http://www.w3.org/2000/svg';
const known = new Set<string>();

/** All icons of a page share their gradients, so a glass icon is only a few more paths. */
const share = (id: string, tag: string, attributes: object, content: string) => {
  if (known.has(id) && document.getElementById(id)) return;
  known.add(id);
  let defs = document.getElementById('t-gloss');
  if (!defs) {
    defs = document.createElementNS(svg, 'svg') as unknown as HTMLElement;
    defs.id = 't-gloss';
    defs.setAttribute('aria-hidden', 'true');
    document.body.append(defs);
  }
  const element = document.createElementNS(svg, tag);
  for (const [name, value] of Object.entries({ id, ...attributes }))
    element.setAttribute(name, String(value));
  element.innerHTML = content;
  defs.append(element);
};
const shareGradient = (id: string) => {
  const { stops, circle } = gradientOf(id);
  const [x1, y1, x2, y2] = across;
  share(
    id,
    circle ? 'radialGradient' : 'linearGradient',
    {
      gradientUnits: 'userSpaceOnUse',
      ...(circle ? { cx: circle[0], cy: circle[1], r: circle[2] } : { x1, y1, x2, y2 }),
    },
    stops
      .map(
        ([at, color, opacity]) =>
          `<stop offset="${at}" stop-color="${color}" stop-opacity="${opacity}"/>`,
      )
      .join(''),
  );
};

const Thing = ({ name }: { name: IconName }) => {
  const icon = icons[name];
  useLayoutEffect(() => {
    if (!('solid' in icon)) return;
    for (const id of ['t-body', 't-near', 't-far', `t-glow-${name}`, `t-lamp-${name}`])
      shareGradient(id);
    share(`t-cut-${name}`, 'clipPath', {}, `<path d="${icon.solid}"/>`);
  }, [icon, name]);
  if (!('solid' in icon)) return null;
  // Only a surface of glass shows the parts with `t-gloss`, see `--t-on-glass`.
  const edge = (kind: 'near' | 'far') => {
    const [x, y] = gloss.edges[kind];
    return (
      <path
        d={around + icon.outside}
        fill={`url(#t-${kind})`}
        fillRule="evenodd"
        transform={`translate(${x} ${y})`}
        data-by={`${x} ${y}`}
        data-of={name}
      />
    );
  };
  return (
    <>
      <path className="t-solid" d={icon.solid} />
      <g className="t-gloss" clipPath={`url(#t-cut-${name})`}>
        <path d={icon.solid} fill="url(#t-body)" />
        <path className="t-lamp" d={icon.solid} fill={`url(#t-glow-${name})`} />
        {edge('far')}
        {edge('near')}
      </g>
      <path className="t-lit" d={icon.lit} />
      <path className="t-gloss t-lamp" d={icon.lit} fill={`url(#t-lamp-${name})`} />
    </>
  );
};

/**
 * A thing is a dark shape with one lit opening. A control is a plain line. The grid is 24 by 24.
 * On glass a thing has thickness and catches the light. The surface decides that, not the icon.
 */
export const Icon = ({ name, className = '' }: { name: IconName; className?: string }) => {
  const icon = icons[name];
  return (
    <svg
      className={`t-icon ${className}`.trim()}
      data-icon={name}
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      {'line' in icon ? <path d={icon.line} /> : <Thing name={name} />}
    </svg>
  );
};
