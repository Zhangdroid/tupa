import { type RefObject, useEffect, useRef } from 'react';
import { scheme } from '../engine/materials';
import { calm, clamp, type SpringValues } from '../engine/motion';
import { drawLens, onFrame, wake } from '../engine/stage';
import { useSpring } from '../hooks';

const FOLLOW: SpringValues = { duration: 0.22, bounce: 0.08 };
const SETTLE: SpringValues = { duration: 0.7, bounce: 0.35 };
const ARRIVE: SpringValues = { duration: 1.7, bounce: 0.05 };
const STEPS: Record<string, [number, number]> = {
  ArrowLeft: [-40, 0],
  ArrowRight: [40, 0],
  ArrowUp: [0, -40],
  ArrowDown: [0, 40],
};

export interface DropletProps {
  /** The text it comes to rest on. */
  target: RefObject<HTMLElement | null>;
  'aria-label': string;
}

/**
 * A free glass drop that magnifies the title beneath it. Drag it, or focus it and use the arrows. It
 * moves inside its parent element, which has to be positioned.
 */
export const Droplet = ({ target, 'aria-label': label }: DropletProps) => {
  const ref = useRef<HTMLButtonElement>(null);
  const x = useSpring(0, 'morph');
  const y = useSpring(0, 'morph');
  const grip = useSpring(0, 'lift');
  useEffect(() => {
    const element = ref.current!;
    const container = element.parentElement!;
    const controller = new AbortController();
    const { signal } = controller;
    let drag: [number, number] | null = null;
    let untouched = true;
    const size = () => element.offsetWidth;
    const home = (): [number, number] => {
      const text = (target.current ?? container).getBoundingClientRect();
      const box = container.getBoundingClientRect();
      return [
        Math.min(text.right - box.left - size() * 0.72, box.width - size() * 0.8),
        text.top - box.top + text.height / 2 - size() / 2,
      ];
    };
    const goHome = () => {
      const [left, top] = home();
      x.set(left);
      y.set(top);
    };
    element.style.width = element.style.height = `${clamp(innerWidth * 0.17, 104, 176)}px`;
    goHome();
    void document.fonts.ready.then(() => {
      if (!untouched || signal.aborted) return;
      goHome();
      if (!calm()) {
        x.set(-size() * 0.4);
        x.to(home()[0], ARRIVE);
      }
      wake(400);
    });
    addEventListener(
      'resize',
      () => {
        if (untouched) goHome();
        else x.to(clamp(x.target, -20, container.offsetWidth - size() + 20));
      },
      { signal },
    );
    element.addEventListener(
      'pointerdown',
      (event) => {
        untouched = false;
        drag = [event.clientX - x.x, event.clientY - y.x];
        grip.to(1);
        x.config = y.config = FOLLOW;
        element.setPointerCapture(event.pointerId);
      },
      { signal },
    );
    element.addEventListener(
      'pointermove',
      (event) => {
        if (!drag) return;
        const box = container.getBoundingClientRect();
        x.to(clamp(event.clientX - drag[0], -size() * 0.3, box.width - size() * 0.7));
        y.to(clamp(event.clientY - drag[1], -10, box.height - size()));
      },
      { signal },
    );
    const release = () => {
      if (!drag) return;
      drag = null;
      grip.to(0);
      x.config = y.config = SETTLE;
    };
    element.addEventListener('pointerup', release, { signal });
    element.addEventListener('pointercancel', release, { signal });
    element.addEventListener(
      'keydown',
      (event) => {
        const move = STEPS[event.key];
        if (!move) return;
        event.preventDefault();
        untouched = false;
        x.to(clamp(x.target + move[0], -20, container.offsetWidth - size() + 20), 'morph');
        y.to(clamp(y.target + move[1], 0, container.offsetHeight - size()), 'morph');
      },
      { signal },
    );
    const stopFrame = onFrame(() => {
      element.style.transform = `translate(${x.x}px,${y.x}px)`;
    });
    const stopLens = drawLens(element, () => {
      const box = container.getBoundingClientRect();
      const base = size();
      const stretch = clamp((Math.abs(x.v) - Math.abs(y.v)) / 9000, -0.09, 0.09);
      const width = base * (1 + stretch + grip.x * 0.07);
      const height = base * (1 - stretch + grip.x * 0.07);
      const centerX = box.left + x.x + base / 2;
      const centerY = box.top + y.x + base / 2;
      return {
        s: [[centerX - width / 2, centerY - height / 2, width, height, 999]],
        tint: [1, 1, 1, 0.02],
        frost: 0,
        bz: base * 0.36,
        h: base * 0.27,
        base: base * 0.03,
        ch: 0.035,
        mag: 0.2,
        sh: scheme(0.13, 0.35),
        shB: 32,
        rim: scheme(0.35, 0.3),
        sat: 1,
      };
    });
    return () => {
      controller.abort();
      stopFrame();
      stopLens();
    };
  }, [grip, target, x, y]);
  return <button ref={ref} type="button" className="t-droplet" aria-label={label} />;
};
