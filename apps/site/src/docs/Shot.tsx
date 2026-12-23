import type { CSSProperties } from 'react';
import type { Lang } from '../content';
import type { Picture } from './markdown';
import taken from './shots/shots.json';

const files = import.meta.glob<string>('./shots/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});
interface Taken {
  size: number[];
  frame: string;
  /** Left, top, width and height of the things to press, as parts of the picture. */
  marks: number[][];
}
const shots = taken as Record<string, Record<Lang, Taken>>;

/** A real screen of Tupa, as it is after the last `scripts/shots.mjs`. Light marks what to press. */
export const Shot = ({ name, alt, lang }: Picture & { lang: Lang }) => {
  const shot = shots[name]?.[lang];
  if (!shot) throw Error(`There is no picture ${name}.`);
  const [width, height] = shot.size;
  const file = (scheme: string) => files[`./shots/${name}.${lang}.${scheme}.webp`];
  return (
    <span className="shot" data-frame={shot.frame}>
      <span style={{ '--shape': width! / height! } as CSSProperties}>
        <picture>
          {file('dark') && <source media="(prefers-color-scheme: dark)" srcSet={file('dark')} />}
          <img src={file('light')} alt={alt} width={width} height={height} loading="lazy" />
        </picture>
        {shot.marks.map(([x, y, w, h], i) => (
          <i
            key={i}
            className="mark"
            style={{
              left: `${x! * 100}%`,
              top: `${y! * 100}%`,
              width: `${w! * 100}%`,
              height: `${h! * 100}%`,
            }}
          >
            {shot.marks.length > 1 && <b>{i + 1}</b>}
          </i>
        ))}
      </span>
    </span>
  );
};
