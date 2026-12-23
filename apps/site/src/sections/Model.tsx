import { useEffect, useRef, useState } from 'react';
import cabinet from '../models/cabinet.webp';
import cloud from '../models/cloud.webp';
import computer from '../models/house.webp';
import letter from '../models/letter.webp';
import nas from '../models/nas.webp';
import padlock from '../models/padlock.webp';
import phone from '../models/phone.webp';
import rack from '../models/server.webp';
import ground from '../models/suitcase-ground.webp';
import suitcase from '../models/suitcase.webp';
import { Turn, turnable } from '../scene/turn';
import type { Seat, turntable } from '../scene/turntable';
import { type ModelName, VIEWS } from '../scene/views';

const STILLS = { computer, nas, cloud, phone, letter, cabinet, padlock, suitcase, rack };
/** The home page lifts the suitcase, so its ground is a picture of its own. */
const GROUNDS: Partial<Record<ModelName, string>> = { suitcase: ground };

/**
 * A thing of the house that leans to the mouse and can be turned around. It is a picture until then,
 * so a page full of them costs nothing. What draws it is loaded at the first touch.
 */
export const Model = ({ name }: { name: ModelName }) => {
  const frame = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);
  useEffect(() => {
    const turn = new Turn(VIEWS[name].facing);
    const seat: Seat = { name, turn, canvas: canvas.current!, onShow: setLive };
    let table: typeof turntable | undefined;
    let asked = false;
    let gone = false;
    const wake = () => {
      table?.()?.wake(seat);
      if (asked) return;
      asked = true;
      // Without a connection it stays a picture.
      import('../scene/turntable').then(
        (loaded) => {
          table = loaded.turntable;
          if (!gone) wake();
        },
        () => (asked = false),
      );
    };
    const stop = turnable(frame.current!, turn, wake);
    return () => {
      gone = true;
      stop();
      table?.()?.leave(seat);
    };
  }, [name]);
  const under = GROUNDS[name];
  return (
    <span ref={frame} className="model" data-live={live || undefined}>
      {under && <img src={under} alt="" loading="lazy" draggable={false} />}
      <img src={STILLS[name]} alt="" loading="lazy" draggable={false} />
      <canvas ref={canvas} aria-hidden="true" />
    </span>
  );
};
