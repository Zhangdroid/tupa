import type { Cloud } from './cloud';
import type { SceneName } from './names';
import { clamp } from './geometry';
import type { PalettePair } from './palettes';
import { SceneRenderer } from './renderer';

const COUNT = 1024 * 512;
/** An untouched picture comes to rest after this long, to save battery. */
const REST_AFTER = 20_000;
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
  private slow = 0;
  private coarse = 1;
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly watchers: { disconnect(): void }[] = [];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    scene: SceneName,
    private palette: PalettePair,
    private readonly isDark: () => boolean,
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
    const theme = new MutationObserver(() => this.wake());
    theme.observe(document.documentElement, { attributes: true });
    this.watchers.push(intersection, size, theme);
    document.addEventListener('visibilitychange', this.wake);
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
    const dt = clamp(elapsed / 1000, 0.001, 0.034);
    this.last = now;
    const still = this.calm.matches;
    const ready = this.renderer.has(this.from) && this.renderer.has(this.to);
    if (ready) {
      // Halve the grains when this device cannot keep up.
      if (this.gathered > 0.2 && elapsed < 400 && this.coarse < 4) {
        this.slow = elapsed > 27 ? this.slow + 1 : Math.max(0, this.slow - 2);
        if (this.slow > 24) [this.coarse, this.slow] = [this.coarse * 2, 0];
      }
      this.settle(dt);
      this.gathered = still ? 1 : Math.min(1, this.gathered + dt / 1.7);
      // Slow down before stopping, so the rest is not noticed.
      if (!still) this.time += dt * clamp((this.restAt - now) / 3000);
      this.angle += (this.angleTarget - this.angle) * Math.min(1, dt * 6);
    }
    this.renderer.draw({
      from: this.from,
      to: this.to,
      morph: this.morph,
      gathered: this.gathered,
      angle: this.angle + (still ? 0 : Math.sin(this.time * 0.42) * 0.05),
      time: this.time,
      palette: this.palette[this.isDark() ? 'dark' : 'light'],
      stride: Math.max(this.coarse, strideFor(this.canvas.clientWidth)),
    });
    const moving = this.morph !== this.target || Math.abs(this.angle - this.angleTarget) > 0.002;
    if (ready && (moving || this.gathered < 1 || (!still && now < this.restAt))) this.next();
  };

  dispose() {
    cancelAnimationFrame(this.request);
    document.removeEventListener('visibilitychange', this.wake);
    for (const watcher of this.watchers.splice(0)) watcher.disconnect();
    this.renderer.dispose();
  }
}
