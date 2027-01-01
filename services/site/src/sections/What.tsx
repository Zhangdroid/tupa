import { calm, Icon } from '@tupa/controls';
import { type RefObject, useEffect, useMemo, useRef } from 'react';
import { docHref } from '../address';
import { type Lang, useCopy, useLang } from '../content';
import addEn from '../films/add.en.mp4';
import addedEn from '../films/add.en.webp';
import addZh from '../films/add.zh.mp4';
import addedZh from '../films/add.zh.webp';
import addFirstEn from '../films/add.first.en.webp';
import addFirstZh from '../films/add.first.zh.webp';
import dark from '../models/home-dark.webp';
import lit from '../models/home.webp';
import type { Box } from '../scene/pour';
import { Lamps } from '../scene/rooms';
import { Story, STORY } from '../scene/story';
import { Headline } from './Headline';
import { Words } from './Lines';
import { ChatGPT, Claude } from './Logos';
import { useTurning } from './Model';

/** A real film of Trip, and how it begins and ends. scripts/shots.mjs takes it. */
const FILMS = {
  en: { film: addEn, first: addFirstEn, last: addedEn },
  zh: { film: addZh, first: addFirstZh, last: addedZh },
} as const;
/** Two talks in the assistants that people have already. Drawn, because the screens are not ours. */
const TALKS = [
  { name: 'Claude', logo: <Claude /> },
  { name: 'ChatGPT', logo: <ChatGPT /> },
];
/** Where the new plan stands at the end of the first film, as a part of it. */
const PLAN: Record<Lang, Box> = {
  en: { x: 0.075, y: 0.556, w: 0.5, h: 0.051 },
  zh: { x: 0.075, y: 0.526, w: 0.5, h: 0.045 },
};

/**
 * What Tupa is, told once with one plan: someone adds it in Trip, it flies to their own server, and
 * the AI they already use answers with it. The scroll tells it, forwards and backwards. Where there is no room for
 * that, or no wish for motion, the same three things stand side by side.
 */
export const What = () => {
  const { what } = useCopy();
  const lang = useLang();
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const card = useRef<HTMLSpanElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const talks = useRef<HTMLSpanElement>(null);
  const lamps = useMemo(() => new Lamps(), []);
  const house = useTurning('home', lamps);
  const { film, first, last } = FILMS[lang];
  const plan = PLAN[lang];
  useEffect(() => {
    if (calm()) return;
    const start = () =>
      new Story({
        section: section.current!,
        canvas: canvas.current!,
        card: card.current!,
        film: video.current!,
        talks: talks.current!,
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
  }, [plan, house.frame]);
  const pictures = [
    <span key="app" className="phone">
      {/* Under the film, so the screen is never empty while that loads. */}
      <img src={first} alt="" width="640" height="1280" loading="lazy" />
      <video
        ref={video}
        data-src={film}
        muted
        playsInline
        preload="none"
        tabIndex={-1}
        aria-hidden
      />
      {/* It shows once the film is over, or where none may play. */}
      <img src={last} alt={what.picture} width="640" height="1280" loading="lazy" />
    </span>,
    <span key="server" className="plot">
      <span ref={house.frame} className="model small-house" data-live={house.live || undefined}>
        <img src={dark} alt="" loading="lazy" draggable={false} />
        <img src={lit} alt="" loading="lazy" draggable={false} />
        <canvas ref={house.canvas} aria-hidden="true" />
      </span>
    </span>,
    <span key="ai" ref={talks} className="talks">
      <span>
        {what.talks.map(({ ask, say }, i) => (
          <span key={ask} className="talk">
            <b>
              {TALKS[i]!.logo}
              {TALKS[i]!.name}
            </b>
            <span className="asks">
              {ask.split('*').map((part, j) => (j % 2 ? <em key={part}>{part}</em> : part))}
            </span>
            <span className="says-it">{say}</span>
          </span>
        ))}
      </span>
    </span>,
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
                <p>
                  {text}
                  {i === 2 && (
                    <>
                      {' '}
                      <a href={docHref('ai')}>{what.connect}</a>
                    </>
                  )}
                </p>
              </div>
            </li>
          ))}
        </ul>
        <span ref={card} className="lifted" aria-hidden="true">
          <time>{what.plan.time}</time>
          <Icon name="bowl" />
          {what.plan.name}
        </span>
        <canvas ref={canvas} className="grains" aria-hidden="true" />
      </div>
      <span id="agents" />
    </section>
  );
};
