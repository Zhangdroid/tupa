import { tokens } from '../../../../shared/design/tokens/generated/tokens';

export interface SpringValues {
  duration: number;
  bounce: number;
}
/** A spring from tokens.json, or its own values. */
export type SpringConfig = keyof typeof tokens.spring | SpringValues;

let reduced: MediaQueryList | undefined;
/** Whether the person asked for less motion. */
export const calm = () => {
  if (typeof matchMedia === 'undefined') return false;
  reduced ??= matchMedia('(prefers-reduced-motion:reduce)');
  return reduced.matches;
};

export const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
export const mix = (from: number, to: number, amount: number) => from + (to - from) * amount;
export const smooth = (from: number, to: number, value: number) => {
  const x = clamp((value - from) / (to - from));
  return x * x * (3 - 2 * x);
};

// Only springs in motion are listed, so a spring needs no cleanup when its control unmounts.
const moving = new Set<Spring>();
let onStart = () => {};

/** The stage registers its wake function here, so a spring can restart the frame loop. */
export const onSpringStart = (callback: () => void) => {
  onStart = callback;
};

/** A spring that keeps its velocity when the target changes. */
export class Spring {
  x: number;
  v = 0;
  target: number;
  config: SpringConfig;

  constructor(value: number, config: SpringConfig) {
    this.x = this.target = value;
    this.config = config;
  }
  to(target: number, config?: SpringConfig) {
    this.target = target;
    if (config) this.config = config;
    if (calm()) {
      this.x = target;
      this.v = 0;
    } else if (this.x !== target || this.v) moving.add(this);
    onStart();
    return this;
  }
  /** Jumps to a value without moving. */
  set(value: number) {
    this.x = this.target = value;
    this.v = 0;
  }
  /** Adds velocity without changing the target. */
  kick(velocity: number) {
    if (!velocity || calm()) return;
    this.v += velocity;
    moving.add(this);
  }
  step(dt: number) {
    const { duration, bounce } =
      typeof this.config === 'string' ? tokens.spring[this.config] : this.config;
    const omega = (2 * Math.PI) / duration;
    const friction = 2 * (1 - bounce) * omega;
    const steps = Math.ceil(dt / 0.004);
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.v += (omega * omega * (this.target - this.x) - friction * this.v) * h;
      this.x += this.v * h;
    }
    if (Math.abs(this.target - this.x) < 0.002 && Math.abs(this.v) < 0.02) {
      this.x = this.target;
      this.v = 0;
      return false;
    }
    return true;
  }
}

/** Advances every moving spring. Returns true while something still moves. */
export const stepSprings = (dt: number) => {
  for (const spring of moving) {
    if (!spring.step(dt)) moving.delete(spring);
  }
  return moving.size > 0;
};
