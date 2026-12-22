import type { Cloud } from './cloud';
import type { SceneName } from './names';
import { clamp } from './geometry';
import type { PalettePair } from './palettes';
import { MAX_PUSHES, type Place, type Push, SceneRenderer } from './renderer';

const COUNT = 1024 * 512;
/** An untouched picture comes to rest after this long, to save battery. */
const REST_AFTER = 20_000;
const windowPlace = (target: Element | Place) =>
  target instanceof Element ? target.getBoundingClientRect() : target;
/** Fewer grains when the picture is small. */
const strideFor = (width: number) => (width < 220 ? 4 : width < 330 ? 2 : 1);

const clouds = new Map<SceneName, Promise<Cloud>>();
/** Scatter in a worker once for each scene and page. */
export const loadCloud = (name: SceneName) => {
  let cloud = clouds.get(name);
  if (!cloud) {
    cloud = scatter(name).catch(async () => (await import('./cloud')).createCloud(name, COUNT));
    clouds.set(name, cloud);
  }
  return cloud;
};
const scatter = (name: SceneName) =>
  new Promise<Cloud>((resolve, reject) => {
    const worker = new Worker(new URL('./cloud.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<Cloud>) => {
      resolve(data);
      worker.terminate();
    };
    worker.onerror = (event) => {
      event.preventDefault();
      worker.terminate();
      reject(Error('worker_failed'));
    };
    worker.postMessage({ name, count: COUNT });
  });

/** From the finest picture to the fastest. Fewer grains look coarse, so that comes last. */
const qualities = [
  { sharpness: 3, stride: 1 },
  { sharpness: 2, stride: 1 },
  { sharpness: 1.5, stride: 1 },
  { sharpness: 1.5, stride: 2 },
];
/** Lowers the quality when frames are slow for a while, and tries the finer one again later. */
export class Quality {
  private level = 0;
  private slow = 0;
  private fast = 0;
  private patience = 5;
  private ignoreUntil = Infinity;

  get current() {
    return qualities[this.level]!;
  }
  /** Loading, gathering and coming back to the tab say nothing about the device. */
  pause(now: number) {
    this.ignoreUntil = now + 2000;
    this.slow = this.fast = 0;
  }
  frame(now: number, elapsed: number) {
    if (now < this.ignoreUntil || elapsed > 400) return;
    this.slow = elapsed > 27 ? this.slow + 1 : Math.max(0, this.slow - 2);
    this.fast = elapsed < 21 ? this.fast + elapsed / 1000 : 0;
    if (this.slow > 24 && this.level < qualities.length - 1) {
      this.level++;
      this.pause(now);
    } else if (this.fast > this.patience && this.level > 0) {
      this.level--;
      // A level that was too slow before gets fewer and fewer chances.
      this.patience *= 3;
      this.pause(now);
    }
  }
}

/** Grains part around the pointer, and a moment later they find their way back. */
class Wake {
  private trail: { x: number; y: number; age: number; force: number }[] = [];
  private hover: { x: number; y: number } | undefined;
  private strength = 0;
  private at = { x: 0, y: 0 };

  move(x: number, y: number) {
    if (!this.hover && this.strength < 0.05) this.at = { x, y };
    this.hover = { x, y };
    const last = this.trail.at(-1);
    if (!last || Math.hypot(last.x - x, last.y - y) > 26) this.add(x, y, 0.8);
  }
  press(x: number, y: number) {
    this.add(x, y, 1.6);
  }
  leave() {
    this.hover = undefined;
  }
  private add(x: number, y: number, force: number) {
    this.trail.push({ x, y, age: 0, force });
    if (this.trail.length > MAX_PUSHES - 1) this.trail.shift();
  }
  step(dt: number, radius: number): Push[] {
    for (const point of this.trail) point.age += dt;
    this.trail = this.trail.filter(({ age }) => age < 2.6);
    this.strength += ((this.hover ? 0.75 : 0) - this.strength) * Math.min(1, dt * 5);
    if (this.hover)
      for (const axis of ['x', 'y'] as const)
        this.at[axis] += (this.hover[axis] - this.at[axis]) * Math.min(1, dt * 14);
    const pushes = this.trail.map(({ x, y, age, force }) => ({
      x,
      y,
      radius: radius * (force > 1 ? 1.5 : 0.8),
      strength: force * Math.min(1, age / 0.16) * Math.exp(-Math.max(0, age - 0.16) / 0.55),
    }));
    if (this.strength > 0.01) pushes.push({ ...this.at, radius, strength: this.strength });
    return pushes;
  }
  get busy() {
    return this.trail.length > 0 || (!this.hover && this.strength > 0.01);
  }
}

/**
 * Keeps one canvas showing a scene. `show` morphs to another one. `scrub` follows a finger between
 * two scenes. The loop stops while the canvas is off screen.
 */
export class SceneStage {
  private readonly renderer: SceneRenderer;
  private from: SceneName;
  private to: SceneName;
  private morph = 0;
  private speed = 0;
  private target = 0;
  private held = false;
  private queued: SceneName | undefined;
  private gathered = 0;
  private angle = 0;
  private angleTarget = 0;
  private time = 0;
  private restAt = 0;
  private last = 0;
  private request = 0;
  private visible = true;
  private readonly quality = new Quality();
  private readonly returned = () => {
    this.quality.pause(performance.now());
    this.wake();
  };
  private readonly parting = new Wake();
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly watchers: { disconnect(): void }[] = [];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    scene: SceneName,
    private palette: PalettePair,
    private readonly isDark: () => boolean,
    /** The place of the scene, when the canvas is larger than the picture. */
    private frame?: HTMLElement | Place,
    /** Selects the text that grains keep away from. */
    private readonly quiet?: string,
  ) {
    this.renderer = new SceneRenderer(canvas);
    this.from = this.to = scene;
    this.need(scene);
    const intersection = new IntersectionObserver(([entry]) => {
      this.visible = entry!.isIntersecting;
      this.wake();
    });
    intersection.observe(canvas);
    const size = new ResizeObserver(() => this.wake());
    size.observe(canvas);
    if (frame instanceof HTMLElement) size.observe(frame);
    const theme = new MutationObserver(() => this.wake());
    theme.observe(document.documentElement, { attributes: true });
    this.watchers.push(intersection, size, theme);
    document.addEventListener('visibilitychange', this.returned);
  }

  private need(name: SceneName) {
    if (this.renderer.has(name)) return;
    void loadCloud(name).then((cloud) => {
      if (this.watchers.length) this.renderer.add(cloud);
      this.wake();
    });
  }

  /** Load a scene that is likely to come next. */
  prepare(name: SceneName) {
    this.need(name);
  }

  show(name: SceneName) {
    this.need(name);
    this.queued = undefined;
    const current = this.target ? this.to : this.from;
    if (name === current) return this.wake();
    if (this.morph === 0) [this.to, this.target] = [name, 1];
    else if (this.morph === 1)
      [this.from, this.to, this.morph, this.target] = [this.to, name, 0, 1];
    // Turn back halfway instead of finishing first.
    else if (name === this.from || name === this.to) this.target = name === this.to ? 1 : 0;
    else this.queued = name;
    this.wake();
  }

  /** Show a point between two scenes. End with `release`. */
  scrub(from: SceneName, to: SceneName, morph: number) {
    this.need(from);
    this.need(to);
    this.held = true;
    this.queued = undefined;
    [this.from, this.to, this.morph, this.speed] = [from, to, clamp(morph), 0];
    this.wake();
  }

  release(target: 0 | 1, speed = 0) {
    this.held = false;
    [this.target, this.speed] = [target, speed];
    this.wake();
  }

  /** Turn the scene a little, for example with the pointer. */
  turn(angle: number) {
    this.angleTarget = angle;
    this.wake();
  }

  /** Grains near this point of the window move aside. */
  part(x: number, y: number, pressed = false) {
    if (this.calm.matches) return;
    const { left, top } = this.canvas.getBoundingClientRect();
    if (pressed) this.parting.press(x - left, y - top);
    else this.parting.move(x - left, y - top);
    this.wake();
  }

  /** The pointer left, so the grains return. */
  unpart() {
    this.parting.leave();
    this.wake();
  }

  /** Moves the scene to a part of the window. Call it for every frame of an animation. */
  moveTo(place: Place) {
    this.frame = place;
    this.wake();
  }

  /** From the window to the canvas. Both may have moved since the last frame. */
  private onCanvas({ x, y, width, height }: Place): Place {
    const { left, top } = this.canvas.getBoundingClientRect();
    return { x: x - left, y: y - top, width, height };
  }

  recolor(palette: PalettePair) {
    this.palette = palette;
    this.wake();
  }

  private settle(dt: number) {
    if (this.held) return;
    if (this.calm.matches) {
      [this.morph, this.speed] = [this.target, 0];
    } else {
      // A waiting scene hurries the current morph along.
      const w = this.queued ? 9 : 4.6;
      for (let i = 0; i < 4; i++) {
        this.speed += (w * w * (this.target - this.morph) - 2 * w * this.speed) * (dt / 4);
        this.morph += this.speed * (dt / 4);
      }
      if (Math.abs(this.target - this.morph) < 0.001 && Math.abs(this.speed) < 0.01)
        [this.morph, this.speed] = [this.target, 0];
    }
    if (this.queued && this.morph === this.target) this.show(this.queued);
  }

  readonly wake = () => {
    this.restAt = performance.now() + REST_AFTER;
    this.next();
  };

  private next() {
    if (!this.request && this.watchers.length) this.request = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number) => {
    this.request = 0;
    if (!this.visible || document.hidden) return;
    const elapsed = now - this.last;
    const dt = clamp(elapsed / 1000, 0.001, 0.1);
    this.last = now;
    const still = this.calm.matches;
    const ready = this.renderer.has(this.from) && this.renderer.has(this.to);
    if (ready) {
      if (this.gathered < 1) this.quality.pause(now);
      else this.quality.frame(now, elapsed);
      this.settle(dt);
      this.gathered = still ? 1 : Math.min(1, this.gathered + dt / 1.7);
      // Slow down before stopping, so the rest is not noticed.
      if (!still) this.time += dt * clamp((this.restAt - now) / 3000);
      this.angle += (this.angleTarget - this.angle) * Math.min(1, dt * 6);
    }
    const place = this.frame && this.onCanvas(windowPlace(this.frame));
    const text = this.quiet ? document.querySelector(this.quiet) : null;
    const width = place?.width ?? this.canvas.clientWidth;
    const pushes = this.parting.step(dt, clamp(width * 0.15, 50, 120));
    this.renderer.draw({
      from: this.from,
      to: this.to,
      morph: this.morph,
      gathered: this.gathered,
      angle: this.angle + (still ? 0 : Math.sin(this.time * 0.42) * 0.05),
      time: this.time,
      palette: this.palette[this.isDark() ? 'dark' : 'light'],
      sharpness: this.quality.current.sharpness,
      stride: Math.max(this.quality.current.stride, strideFor(width)),
      ...(place ? { place } : {}),
      quiet: text ? this.onCanvas(windowPlace(text)) : undefined,
      pushes,
    });
    const moving = this.morph !== this.target || Math.abs(this.angle - this.angleTarget) > 0.002;
    if (
      ready &&
      (moving || this.parting.busy || this.gathered < 1 || (!still && now < this.restAt))
    )
      this.next();
  };

  dispose() {
    cancelAnimationFrame(this.request);
    document.removeEventListener('visibilitychange', this.returned);
    for (const watcher of this.watchers.splice(0)) watcher.disconnect();
    this.renderer.dispose();
  }
}
