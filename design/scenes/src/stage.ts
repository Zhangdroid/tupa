import { Strain } from '@tupa/controls';
import type { Cloud } from './cloud';
import type { SceneName } from './names';
import { clamp } from './geometry';
import { palette } from './palettes';
import { Field } from './field';
import { type Pace, standsStill } from './pace';
import { type Place, SceneRenderer } from './renderer';

const COUNT = 1024 * 512;
/** An untouched picture comes to rest after this long, to save battery. */
const REST_AFTER = 20_000;
/** Half the frames are enough for the slow drift, once nobody has touched it for this long. */
const DRIFT_AFTER = 2500;
const windowPlace = (target: Element | Place) =>
  target instanceof Element ? target.getBoundingClientRect() : target;
/** Fewer grains when the picture is small. */
const strideFor = (width: number) => (width < 160 ? 4 : width < 240 ? 2 : 1);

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
  { sharpness: 1, stride: 2 },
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
  /** Late frames mean little without `behind`: a computer that saves its battery shows 30 a second. */
  frame(now: number, elapsed: number, behind = elapsed > 21) {
    if (now < this.ignoreUntil || elapsed > 400) return;
    this.slow = behind && elapsed > 27 ? this.slow + 1 : Math.max(0, this.slow - 2);
    this.fast = behind ? 0 : this.fast + elapsed / 1000;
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
  /** Asked for, but not loaded yet. The picture before it goes on moving until then. */
  private awaited: SceneName | undefined;
  private gathered = 0;
  private angle = 0;
  private angleTarget = 0;
  private time = 0;
  private restAt = 0;
  private last = 0;
  private request = 0;
  /** Where the last frame put the picture. */
  private drawn: Place | undefined;
  private visible = true;
  private readonly quality = new Quality();
  private readonly strain: Strain;
  private touched = 0;
  private pause = 0;
  private covered = false;
  /** The picture keeps its place in the window while the page scrolls. */
  private still = false;
  private readonly returned = () => {
    this.quality.pause(performance.now());
    this.wake();
  };
  private readonly parting = new Field();
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly watchers: { disconnect(): void }[] = [];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    scene: SceneName,
    private readonly isDark: () => boolean,
    /** The place of the scene, when the canvas is larger than the picture. */
    private frame?: HTMLElement | Place,
    /** Selects the text that grains keep away from. */
    private readonly quiet?: string,
    /** Selects the ground that the picture stands on. The first one in sight counts. */
    private readonly ground?: string,
    /** Moves a canvas that covers the window along with the page. */
    private readonly pace?: Pace,
  ) {
    this.renderer = new SceneRenderer(canvas);
    this.strain = new Strain(this.renderer.gl);
    this.from = this.to = scene;
    this.need(scene);
    const intersection = new IntersectionObserver(([entry]) => {
      this.visible = entry!.isIntersecting;
      this.wake();
    });
    intersection.observe(canvas);
    const size = new ResizeObserver(() => {
      if (this.frame instanceof HTMLElement) this.still = standsStill(this.frame);
      this.wake();
    });
    size.observe(canvas);
    if (frame instanceof HTMLElement) {
      size.observe(frame);
      // The page can grow and move the picture without changing its size.
      const page = new ResizeObserver(() => this.follow());
      page.observe(document.body);
      this.watchers.push(page);
    }
    const theme = new MutationObserver(() => this.wake());
    theme.observe(document.documentElement, { attributes: true });
    this.watchers.push(intersection, size, theme);
    document.addEventListener('visibilitychange', this.returned);
  }

  private need(name: SceneName) {
    if (this.renderer.has(name)) return;
    void loadCloud(name).then((cloud) => {
      if (this.watchers.length) this.renderer.add(cloud);
      if (this.awaited === name) this.show(name);
      this.wake();
    });
  }

  /** Something hides the picture, such as a photo. Nothing is drawn below it. */
  cover(covered: boolean) {
    this.covered = covered;
    if (!covered) this.returned();
  }

  /** Load a scene that is likely to come next. */
  prepare(name: SceneName) {
    this.need(name);
  }

  show(name: SceneName) {
    this.need(name);
    this.queued = undefined;
    const current = this.target ? this.to : this.from;
    const waits = !this.renderer.has(name) && this.renderer.has(current);
    this.awaited = waits ? name : undefined;
    if (waits || name === current) return this.wake();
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
    this.queued = this.awaited = undefined;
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
    this.parting.move(x - left, y - top, pressed);
    this.wake();
  }

  /** The pointer left, so the grains return. */
  unpart() {
    this.parting.leave();
    this.wake();
  }

  /**
   * Moves the scene to a part of the window. Call it for every frame of an animation. `still` says
   * that this part does not scroll with the page.
   */
  moveTo(place: Place, still = false) {
    this.frame = place;
    this.still = still;
    this.wake();
  }

  /** Draws before the browser shows the new place, so the picture keeps pace with the page. */
  private follow() {
    if (!this.drawn || !(this.frame instanceof HTMLElement)) return this.wake();
    const { x, y } = this.onCanvas(windowPlace(this.frame));
    if (x !== this.drawn.x || y !== this.drawn.y) {
      cancelAnimationFrame(this.request);
      const now = performance.now();
      this.quality.pause(now);
      this.tick(now);
    }
    this.wake();
  }

  /** The height of the ground on the canvas. */
  private floor() {
    if (!this.ground) return undefined;
    for (const element of document.querySelectorAll(this.ground)) {
      const place = windowPlace(element);
      if (place.width) return this.onCanvas(place).y;
    }
    return undefined;
  }

  /** From the window to the canvas. Both may have moved since the last frame. */
  private onCanvas({ x, y, width, height }: Place): Place {
    const { left, top } = this.canvas.getBoundingClientRect();
    return { x: x - left, y: y - top, width, height };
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
    this.touched = performance.now();
    this.restAt = this.touched + REST_AFTER;
    this.next();
  };

  private next() {
    clearTimeout(this.pause);
    if (!this.request && this.watchers.length) this.request = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number) => {
    this.request = 0;
    if (!this.visible || this.covered || document.hidden) return;
    const state = this.renderer.state();
    if (state === 'waits') return this.next();
    if (state === 'failed') return;
    const elapsed = now - this.last;
    const dt = clamp(elapsed / 1000, 0.001, 0.1);
    this.last = now;
    const still = this.calm.matches;
    const ready = this.renderer.has(this.from) && this.renderer.has(this.to);
    if (ready) {
      if (this.gathered < 1) this.quality.pause(now);
      else this.quality.frame(now, elapsed, this.strain.behind);
      this.settle(dt);
      this.gathered = still ? 1 : Math.min(1, this.gathered + dt / 1.7);
      // Slow down before stopping, so the rest is not noticed.
      if (!still) this.time += dt * clamp((this.restAt - now) / 3000);
      this.angle += (this.angleTarget - this.angle) * Math.min(1, dt * 6);
    }
    this.pace?.hold(this.still);
    const place = this.frame && this.onCanvas(windowPlace(this.frame));
    this.drawn = place;
    const text = this.quiet ? document.querySelector(this.quiet) : null;
    const width = place?.width ?? this.canvas.clientWidth;
    const { clientWidth, clientHeight } = this.canvas;
    this.parting.step(dt, clientWidth, clientHeight, clamp(width * 0.13, 36, 70));
    this.renderer.draw({
      from: this.from,
      to: this.to,
      morph: this.morph,
      gathered: this.gathered,
      angle: this.angle + (still ? 0 : Math.sin(this.time * 0.42) * 0.05),
      time: this.time,
      palette: palette[this.isDark() ? 'dark' : 'light'],
      sharpness: this.quality.current.sharpness,
      stride: Math.max(this.quality.current.stride, strideFor(width)),
      ...(place ? { place } : {}),
      quiet: text ? this.onCanvas(windowPlace(text)) : undefined,
      floor: this.floor(),
      field: this.parting,
    });
    this.strain.measure();
    const moving = this.morph !== this.target || Math.abs(this.angle - this.angleTarget) > 0.002;
    if (!ready) return;
    if (moving || this.parting.returning || this.gathered < 1) this.next();
    else if (still || now >= this.restAt) return;
    else if (now < this.touched + DRIFT_AFTER) this.next();
    else this.pause = window.setTimeout(() => this.next(), 24);
  };

  dispose() {
    cancelAnimationFrame(this.request);
    clearTimeout(this.pause);
    document.removeEventListener('visibilitychange', this.returned);
    for (const watcher of this.watchers.splice(0)) watcher.disconnect();
    this.renderer.dispose();
  }
}
