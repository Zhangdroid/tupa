/*
 * How a model turns: it leans to the mouse, follows a finger or a mouse that drags it as far around
 * as someone likes, runs on a little when it is let go, and comes home when nobody looks at it from
 * behind any more. Whoever draws it asks `step` for each frame, and stops when it says so.
 */
import { calm } from './math';

const FULL = Math.PI * 2;
/** How far it leans to the mouse. */
const LEAN = 0.42;
/** A model that was dragged stays as it is for this long, in milliseconds. */
const STAY = 900;

export class Turn {
  x: number;
  private to: number;
  private speed = 0;
  private held = false;
  /** Dragged and let go: it runs on by itself. */
  private free = false;
  private timer = 0;
  private dragged = 0;
  constructor(readonly facing: number) {
    this.x = this.to = facing;
  }
  /** Whether it stands as in the still picture. */
  get isHome() {
    return !this.held && !this.free && !this.speed && this.x === this.facing;
  }
  /** `at` goes from -1 at the left edge to 1 at the right one. */
  lean(at: number) {
    if (!this.held && !this.free && !calm()) this.to = this.near(this.facing + at * LEAN);
  }
  grab() {
    clearTimeout(this.timer);
    this.held = true;
    this.free = false;
    this.speed = 0;
  }
  /** `by` is a part of the width of the model. All of it is half a turn. */
  drag(by: number, seconds: number) {
    this.x += by * Math.PI;
    this.dragged = performance.now();
    this.to = this.x;
    this.speed = this.speed * 0.5 + ((by * Math.PI) / Math.max(seconds, 0.008)) * 0.5;
  }
  release(wake: () => void) {
    if (!this.held) return;
    this.held = false;
    this.free = true;
    // Held still before it was let go, so it stays there.
    if (calm() || performance.now() - this.dragged > 80) this.speed = 0;
    this.timer = window.setTimeout(() => {
      this.free = false;
      this.to = this.near(this.facing);
      wake();
    }, STAY);
  }
  /** Nobody is near any more. */
  leave() {
    if (!this.held && !this.free) this.to = this.near(this.facing);
  }
  /** Goes on by `dt` seconds. Returns whether it still moves. */
  step(dt: number) {
    if (this.held) return false;
    if (this.free) {
      this.speed *= Math.exp(-dt * 3.2);
      this.x += this.speed * dt;
      if (Math.abs(this.speed) < 0.02) this.speed = 0;
      return this.speed !== 0;
    }
    if (calm()) this.x = this.to;
    const rest = this.to - this.x;
    if (Math.abs(rest) < 0.0008 && Math.abs(this.speed) < 0.004) {
      this.speed = 0;
      // The same view, without the full turns on the way.
      this.to -= Math.round((this.to - this.facing) / FULL) * FULL;
      if (Math.abs(this.to - this.facing) < 1e-6) this.to = this.facing;
      this.x = this.to;
      return false;
    }
    // A spring that does not swing over.
    this.speed += (rest * 34 - this.speed * 11.6) * dt;
    this.x += this.speed * dt;
    return true;
  }
  dispose() {
    clearTimeout(this.timer);
  }
  /** The same view, the shortest way from here. */
  private near(angle: number) {
    return angle + Math.round((this.x - angle) / FULL) * FULL;
  }
}

/** A press becomes a drag after this many pixels. Before that it may be a tap on a link. */
const DRAG = 5;

/** Lets someone turn what `element` shows. The page still scrolls up and down under a finger. */
export const turnable = (element: HTMLElement, turn: Turn, wake: () => void) => {
  const stop = new AbortController();
  const { signal } = stop;
  let from = 0;
  let last: { x: number; time: number } | undefined;
  let dragged = false;
  element.style.touchAction = 'pan-y';
  element.style.cursor = 'grab';
  const on = <Name extends keyof HTMLElementEventMap>(
    name: Name,
    listen: (event: HTMLElementEventMap[Name]) => void,
  ) => element.addEventListener(name, listen, { signal });
  on('pointerenter', wake);
  on('pointerdown', (event) => {
    if (event.button) return;
    from = event.clientX;
    last = { x: event.clientX, time: event.timeStamp };
    dragged = false;
    wake();
  });
  on('pointermove', (event) => {
    const box = element.getBoundingClientRect();
    if (last) {
      if (!dragged && Math.abs(event.clientX - from) < DRAG) return;
      if (!dragged) {
        dragged = true;
        element.setPointerCapture(event.pointerId);
        element.style.cursor = 'grabbing';
        turn.grab();
      }
      turn.drag((event.clientX - last.x) / box.width, (event.timeStamp - last.time) / 1000);
      last = { x: event.clientX, time: event.timeStamp };
    } else if (event.pointerType === 'mouse')
      turn.lean(((event.clientX - box.left) / box.width) * 2 - 1);
    wake();
  });
  const end = (event: PointerEvent) => {
    last = undefined;
    element.style.cursor = 'grab';
    turn.release(wake);
    if (event.type === 'pointercancel') turn.leave();
    wake();
  };
  on('pointerup', end);
  on('pointercancel', end);
  on('pointerleave', () => {
    if (!dragged) last = undefined;
    turn.leave();
    wake();
  });
  // Most of them stand in a link. To turn one is not to press it, and nobody drags the link away.
  on('click', (event) => {
    if (dragged) event.preventDefault();
    dragged = false;
  });
  on('dragstart', (event) => event.preventDefault());
  return () => {
    stop.abort();
    turn.dispose();
  };
};
