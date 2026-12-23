import { calm } from '@tupa/controls';
import { type RefObject, useEffect, useMemo, useRef } from 'react';
import { type Lang, useCopy, useLang } from '../content';
import addEn from '../films/add.en.mp4';
import addedEn from '../films/add.en.webp';
import addZh from '../films/add.zh.mp4';
import addedZh from '../films/add.zh.webp';
import addFirstEn from '../films/add.first.en.webp';
import addFirstZh from '../films/add.first.zh.webp';
import askFirstEn from '../films/ask.first.en.webp';
import askFirstZh from '../films/ask.first.zh.webp';
import askEn from '../films/ask.en.mp4';
import answeredEn from '../films/ask.en.webp';
import askZh from '../films/ask.zh.mp4';
import answeredZh from '../films/ask.zh.webp';
import dark from '../models/home-dark.webp';
import lit from '../models/home.webp';
import type { Box } from '../scene/pour';
import { Lamps } from '../scene/rooms';
import { Story, STORY } from '../scene/story';
import { Headline } from './Headline';
import { Words } from './Lines';
import { useTurning } from './Model';

/** Real films of Trip and its assistant, and how each of them ends. scripts/shots.mjs takes them. */
const FILMS = {
  en: { add: [addEn, addedEn], ask: [askEn, answeredEn], starts: [addFirstEn, askFirstEn] },
  zh: { add: [addZh, addedZh], ask: [askZh, answeredZh], starts: [addFirstZh, askFirstZh] },
} as const;
/** Where the new plan stands at the end of the first film, as a part of it. */
const PLAN: Record<Lang, Box> = {
  en: { x: 0.075, y: 0.556, w: 0.5, h: 0.051 },
  zh: { x: 0.075, y: 0.526, w: 0.5, h: 0.045 },
};

/** The last picture lies over the film. It shows once the film is over, or where none may play. */
const Phone = ({
  of: [film, end],
  alt,
  video,
}: {
  of: readonly [string, string];
  alt: string;
  video: RefObject<HTMLVideoElement | null>;
}) => (
  <span className="phone">
    <video ref={video} data-src={film} muted playsInline preload="none" tabIndex={-1} aria-hidden />
    <img src={end} alt={alt} width="640" height="1280" loading="lazy" />
  </span>
);

/**
 * What Tupa is, told once with one plan: someone adds it in Trip, it flies to their own server, and
 * their AI answers with it. The scroll tells it, forwards and backwards. Where there is no room for
 * that, or no wish for motion, the same three things stand side by side.
 */
export const What = () => {
  const { what } = useCopy();
  const lang = useLang();
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const card = useRef<HTMLSpanElement>(null);
  const add = useRef<HTMLVideoElement>(null);
  const ask = useRef<HTMLVideoElement>(null);
  const lamps = useMemo(() => new Lamps(), []);
  const house = useTurning('home', lamps);
  const { add: added, ask: asked, starts } = FILMS[lang];
  const plan = PLAN[lang];
  useEffect(() => {
    if (calm()) return;
    const start = () =>
      new Story({
        section: section.current!,
        canvas: canvas.current!,
        card: card.current!,
        films: [add.current!, ask.current!],
        starts,
        house: house.frame.current!,
        plan,
      });
    const fits = matchMedia(STORY);
    let story = fits.matches ? start() : undefined;
    const onChange = () => {
      story?.dispose();
      story = fits.matches ? start() : undefined;
    };
    fits.addEventListener('change', onChange);
    return () => {
      fits.removeEventListener('change', onChange);
      story?.dispose();
    };
  }, [plan, starts, house.frame]);
  const pictures = [
    <Phone key="app" of={added} alt={what.pictures[0]!} video={add} />,
    <span key="server" className="plot">
      <span ref={house.frame} className="model small-house" data-live={house.live || undefined}>
        <img src={dark} alt="" loading="lazy" draggable={false} />
        <img src={lit} alt="" loading="lazy" draggable={false} />
        <canvas ref={house.canvas} aria-hidden="true" />
      </span>
    </span>,
    <Phone key="ai" of={asked} alt={what.pictures[1]!} video={ask} />,
  ];
  return (
    <section id="what" ref={section}>
      <div className="story wide">
        <div className="says">
          <Headline of={what.title} />
          <p className="t-lead">
            <Words of={what.lead} />
          </p>
        </div>
        <ul className="whole">
          {what.parts.map(({ name, text }, i) => (
            <li key={name}>
              {pictures[i]}
              <div>
                <h3 className="t-heading">{name}</h3>
                <p>{text}</p>
              </div>
            </li>
          ))}
        </ul>
        <span ref={card} className="lifted" aria-hidden="true">
          <img src={added[1]} alt="" loading="lazy" />
        </span>
        <canvas ref={canvas} className="grains" aria-hidden="true" />
      </div>
    </section>
  );
};
