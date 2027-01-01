import { Niche } from '@tupa/controls';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { docHref } from '../address';
import type { Lang } from '../content';
import dark from '../models/home-dark.webp';
import lit from '../models/home.webp';
import { doorstep, Lamps, roomAt } from '../scene/rooms';
import { VIEWS } from '../scene/views';
import { useTurning } from '../sections/Model';
import { GROUPS } from './names';

const NOTES = {
  en: {
    start: 'What it is, installing it, what it costs',
    everyday: 'Trip, all your data, inviting people',
    ai: 'Claude, ChatGPT or your own model',
    care: 'Backups, and fixing what breaks',
    build: 'Make an app, or read how it works',
  },
  zh: {
    start: '是什么、怎么安装、要花多少钱',
    everyday: 'Trip、你的全部数据、邀请别人',
    ai: 'Claude、ChatGPT，或者自己的模型',
    care: '备份，还有出问题时怎么办',
    build: '做一个应用，看看它怎么工作',
  },
} as const;
/** The rooms of the picture, in the order of house.ts. */
const ROOMS = ['start', 'everyday', 'ai', 'care', 'build'] as const;

/**
 * The first screen of the docs: a list of the groups, and beside it a house with a room for each. The list says all
 * of it. The house is the same once more, to look at, to turn and to press: what is near in one is lit in the other.
 */
export const House = ({ lang }: { lang: Lang }) => {
  const lamps = useMemo(() => new Lamps(), []);
  const [near, setNear] = useState(-1);
  const links = useRef<(HTMLAnchorElement | null)[]>([]);
  const sign = useRef<HTMLElement>(null);
  const room = useRef(-1);
  /** The sign stays at its door while the house turns. */
  const place = useCallback((turn: number) => {
    if (room.current < 0) return;
    const [x, y] = doorstep(room.current, { ...VIEWS.home, turn });
    Object.assign(sign.current!.style, { left: `${x * 100}%`, top: `${y * 100}%` });
  }, []);
  const { frame, canvas, hand, live } = useTurning('home', lamps, place);
  const light = useCallback(
    (at: number) => {
      if (at === room.current) return;
      const element = frame.current!;
      room.current = at;
      setNear(at);
      place(hand.current.turn.x);
      lamps.light(at);
      // As long as it is a picture, that is two pictures over each other, and nothing has to be drawn.
      if (element.dataset.live === undefined) lamps.jump();
      else hand.current.wake();
    },
    [frame, hand, lamps, place],
  );
  useEffect(() => {
    const element = frame.current!;
    const find = (event: MouseEvent) => {
      const box = element.getBoundingClientRect();
      const [x, y] = [
        (event.clientX - box.left) / box.width,
        (event.clientY - box.top) / box.height,
      ];
      return roomAt(x, y, { ...VIEWS.home, turn: hand.current.turn.x });
    };
    const stop = new AbortController();
    const { signal } = stop;
    element.addEventListener(
      'pointermove',
      (event) => {
        if (event.pointerType !== 'mouse' || event.buttons) return;
        const at = find(event);
        light(at);
        element.style.cursor = at < 0 ? 'grab' : 'pointer';
      },
      { signal },
    );
    element.addEventListener('pointerleave', () => light(-1), { signal });
    element.addEventListener(
      'click',
      (event) => {
        // A drag ends with a click that was called off.
        if (event.defaultPrevented) return;
        // The link does the rest, also in a new tab.
        links.current[find(event)]?.dispatchEvent(new MouseEvent('click', event));
      },
      { signal },
    );
    return () => stop.abort();
  }, [frame, hand, light]);
  return (
    <>
      <nav className="rooms">
        {ROOMS.map((id, at) => {
          const group = GROUPS.find((one) => one.id === id)!;
          return (
            <a
              key={id}
              ref={(link) => void (links.current[at] = link)}
              href={docHref(group.pages[0])}
              data-near={near === at || undefined}
              onPointerEnter={({ pointerType }) => pointerType === 'mouse' && light(at)}
              onPointerLeave={() => light(-1)}
              onFocus={() => light(at)}
              onBlur={() => light(-1)}
            >
              <Niche icon={group.icon} lit={near === at} />
              <b>{group.title[lang]}</b>
              <span>{NOTES[lang][id]}</span>
            </a>
          );
        })}
      </nav>
      <span
        ref={frame}
        className="model house-model"
        data-live={live || undefined}
        data-near={near >= 0 ? near : undefined}
        aria-hidden="true"
      >
        <img src={dark} alt="" draggable={false} />
        <img src={lit} alt="" draggable={false} />
        <canvas ref={canvas} />
        <b ref={sign} data-near={near >= 0 || undefined}>
          {near >= 0 && GROUPS.find(({ id }) => id === ROOMS[near])!.title[lang]}
        </b>
      </span>
    </>
  );
};
