import { calm } from '@tupa/controls';
import { type RefObject, useEffect, useRef } from 'react';
import films from '../models/films.json';
import padlockFilm from '../models/padlock-film-0.webp';
import padlock from '../models/padlock.webp';
import phoneFilm from '../models/phone-film-0.webp';
import phone from '../models/phone.webp';
import above from '../models/suitcase-above.webp';
import ground from '../models/suitcase-ground.webp';
import suitcase from '../models/suitcase.webp';
import { Film, onArrival } from '../scene/film';

const FILMS = {
  phone: { picture: phone, sheet: phoneFilm, seconds: 0.75, wait: 260 },
  padlock: { picture: padlock, sheet: padlockFilm, seconds: 0.85, wait: 320 },
} as const;
const ease = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2);

/** Plays once when the thing is first seen, and again whenever the pointer comes to it. */
const usePlay = (box: RefObject<HTMLElement | null>, load: () => void, play: () => void) => {
  useEffect(() => {
    const element = box.current!;
    const stop = onArrival(element, load, play);
    const item = element.closest('li') ?? element;
    const onEnter = (event: PointerEvent) => {
      if (event.pointerType === 'mouse') play();
    };
    item.addEventListener('pointerenter', onEnter);
    item.addEventListener('click', play);
    return () => {
      stop();
      item.removeEventListener('pointerenter', onEnter);
      item.removeEventListener('click', play);
    };
  }, [box, load, play]);
};

/** The plug comes out and the light stays on, or the lock opens and its light comes on. */
export const FilmThing = ({ name }: { name: keyof typeof FILMS }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { picture, sheet, seconds, wait } = FILMS[name];
  const { size, count, strips } = films[name];
  const player = useRef<{ load: () => void; play: () => void }>(undefined);
  if (!player.current) {
    const film = new Film({ ...strips[0]!, count, src: sheet });
    let at = film.last;
    let frame = 0;
    let loaded = false;
    let asked = false;
    /** Goes to a frame, then on to the next step. */
    const go = (to: number, next?: () => void) => {
      const from = at;
      const start = performance.now();
      const time = (seconds * 1000 * Math.abs(to - from)) / film.last;
      const tick = (now: number) => {
        const part = time ? Math.min(1, Math.max(0, (now - start) / time)) : 1;
        at = from + (to - from) * ease(part);
        film.draw(canvas.current!.getContext('2d')!, at);
        if (part < 1) frame = requestAnimationFrame(tick);
        else {
          frame = 0;
          next?.();
        }
      };
      frame = requestAnimationFrame(tick);
    };
    const play = () => {
      if (calm()) return;
      if (!loaded) {
        asked = true;
        return;
      }
      if (frame) return;
      frame = -1;
      /* The first time it starts from the other end. */
      if (at === 0) setTimeout(() => go(film.last), wait);
      else go(0, () => (frame = window.setTimeout(() => go(film.last), wait)));
    };
    const load = async () => {
      const still = Object.assign(new Image(), { src: picture });
      await still.decode();
      const c = canvas.current?.getContext('2d');
      if (!c) return;
      c.drawImage(still, 0, 0);
      if (calm()) return;
      await film.load();
      loaded = true;
      at = 0;
      film.draw(c, 0);
      if (asked) play();
    };
    player.current = { load: () => void load().catch(() => {}), play };
  }
  usePlay(canvas, player.current.load, player.current.play);
  return <canvas ref={canvas} width={size[0]} height={size[1]} aria-hidden="true" />;
};

const HOP = 1150;
/** The suitcase jumps up, ready to go. Its shadow has a version for high and one for low. */
export const Suitcase = () => {
  const box = useRef<HTMLDivElement>(null);
  const play = useRef(() => {
    const [low, high, body] = box.current!.children as unknown as HTMLElement[];
    if (calm() || body!.getAnimations().length) return;
    const up = 'cubic-bezier(0.2, 0.7, 0.35, 1)';
    const down = 'cubic-bezier(0.6, 0, 0.85, 0.45)';
    body!.animate(
      [
        { transform: 'none', easing: 'ease-in-out' },
        { transform: 'scale(1.012, 0.968)', offset: 0.15, easing: up },
        { transform: 'translateY(-11%) rotate(-3.2deg)', offset: 0.42, easing: 'ease-in-out' },
        { transform: 'translateY(-10%) rotate(1.8deg)', offset: 0.55, easing: down },
        { transform: 'scale(1.01, 0.975)', offset: 0.72, easing: up },
        { transform: 'translateY(-1.6%) rotate(0.5deg)', offset: 0.84, easing: down },
        { transform: 'none' },
      ],
      HOP,
    );
    const fade = (from: number, to: number) => [
      { opacity: from },
      { opacity: from, offset: 0.15, easing: up },
      { opacity: to, offset: 0.42 },
      { opacity: to, offset: 0.55, easing: down },
      { opacity: from, offset: 0.72 },
      { opacity: from },
    ];
    low!.animate(fade(1, 0), HOP);
    high!.animate(fade(0, 1), HOP);
  }).current;
  const nothing = useRef(() => {}).current;
  usePlay(box, nothing, play);
  return (
    <div className="hop" ref={box}>
      {[ground, above, suitcase].map((src) => (
        <img key={src} src={src} alt="" width="880" height="720" loading="lazy" />
      ))}
    </div>
  );
};
