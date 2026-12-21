import { tokens } from '../../tokens/generated/tokens.js';

export const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;

export const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
export const mix = (from, to, amount) => from + (to - from) * amount;
export const smooth = (from, to, value) => {
  const x = clamp((value - from) / (to - from));
  return x * x * (3 - 2 * x);
};

const active = new Set();
let onStart = () => {};

/** The stage registers its wake function here, so a spring can restart the frame loop. */
export const onSpringStart = (callback) => {
  onStart = callback;
};

/** A spring that keeps its velocity when the target changes. `config` is a token name or values. */
export class Spring {
  constructor(value, config) {
    this.x = this.target = value;
    this.v = 0;
    this.config = config;
    active.add(this);
  }
  to(target, config) {
    this.target = target;
    if (config) this.config = config;
    if (calm) {
      this.x = target;
      this.v = 0;
    }
    onStart();
    return this;
  }
  set(value) {
    this.x = this.target = value;
    this.v = 0;
  }
  step(dt) {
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

/** Advances every spring. Returns true while something still moves. */
export const stepSprings = (dt) => {
  let moving = false;
  for (const spring of active) {
    if (spring.x !== spring.target || spring.v) moving = spring.step(dt) || moving;
  }
  return moving;
};
