import {
  BACK,
  BRICK,
  BRICK_ROWS,
  MEMORIES,
  POINTS,
  SPRING,
  RADIUS,
  RING,
  WALL,
  archData,
  wallBricks,
  type ArchData,
} from './arch';
import ArchWorker from './arch.worker?worker&inline';
import { drawAtlas } from './atlas';
import type { Lang } from '../content';
import { bind, createProgram, dataTexture } from './gl';
import { calm, clamp, eased, lerp, seeded, step } from './math';
import * as S from './shaders';

const ROWS = 6;
const SWARM = 288;
const DOOR = { x: 0, y: -0.7 };

type Spring = { x: number; v: number; to: number };
type State = { reveal: Spring; open: Spring; at: [number, number, number, number]; roll: number };
type Place = [x: number, y: number, scale: number, roll: number];
export type HeroEvents = {
  /** 0 while the memories float, 1 once the wall is taking shape. */
  onPhase: (phase: 0 | 1) => void;
};

const spring = (s: Spring, dt: number, w: number) => {
  for (let i = 0; i < 3; i++) {
    s.v += (w * w * (s.to - s.x) - 2 * w * s.v) * (dt / 3);
    s.x += s.v * (dt / 3);
  }
};

export class Hero {
  private readonly gl: WebGL2RenderingContext;
  private readonly bricks = wallBricks();
  private readonly states: State[];
  private readonly data: Float32Array;
  private readonly programs;
  private readonly textures: Record<string, WebGLTexture> = {};
  private readonly before = new Float32Array(SWARM * SWARM * 4);
  private readonly after = new Float32Array(SWARM * SWARM * 4);
  private readonly rest = new Float32Array(SWARM * SWARM * 4);
  private go = 1;
  private build = 0;
  private hold = 0;
  private phase: 0 | 1 = 0;
  private readonly lamp: Spring = { x: 0, v: 0, to: 0 };
  private readonly dim: Spring = { x: 0, v: 0, to: 0 };
  private readonly look = { x: 0, y: 0 };
  private readonly pointer = { x: 0.4, y: 0.2, inside: false, seen: false };
  private readonly light = { x: 1, y: 0.5, power: 0 };
  private scroll = 0;
  private stride = 1;
  private slow = 0;
  private maxDpr = 2;
  private last = 0;
  private time = 0;
  private frame = 0;
  private visible = true;
  private ready = false;
  private busy = false;
  private closed = false;
  private readonly still = calm();
  private readonly watcher: IntersectionObserver;
  private view = { w: 1, h: 1, fx: 1, fy: 1, sx: 0, sy: 0, dist: 4.3, pitch: 0, yaw: 0, lift: 0 };

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private lang: Lang,
    private readonly events: HeroEvents,
  ) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    gl.bindVertexArray(gl.createVertexArray());
    this.programs = {
      sky: createProgram(gl, S.SKY_V, S.SKY_F),
      brick: createProgram(gl, S.BRICK_V, S.BRICK_F),
      floor: createProgram(gl, S.FLOOR_V, S.FLOOR_F),
      point: createProgram(gl, S.POINT_V, S.POINT_F),
      swarm: createProgram(gl, S.SWARM_V, S.POINT_F),
      glow: createProgram(gl, S.GLOW_V, S.GLOW_F),
    };
    this.states = this.bricks.map(() => ({
      reveal: { x: 0, v: 0, to: 0 },
      open: { x: 0, v: 0, to: 0 },
      at: [0, 0, 1, 1],
      roll: 0,
    }));
    this.data = new Float32Array(this.bricks.length * ROWS * 4);
    this.measure();
    this.scatter();
    this.restSwarm();
    this.watcher = new IntersectionObserver(([entry]) => {
      this.visible = entry?.isIntersecting ?? true;
      this.wake();
    });
    this.watcher.observe(canvas);
    document.addEventListener('visibilitychange', this.wake);
    addEventListener('resize', this.wake);
    void this.load();
  }

  private async load() {
    /* The drawings use the page font, so wait for it, but never for long. */
    const late = new Promise((done) => setTimeout(done, 2500));
    await Promise.race([
      Promise.all([
        document.fonts.load('700 40px "WenYuan Rounded SC"', 'Boarding pass 登机牌'),
        document.fonts.load('500 40px "WenYuan Rounded SC"', 'Boarding pass 登机牌'),
      ]).catch(() => undefined),
      late,
    ]);
    this.paint();
    const { gl } = this;
    const arch = await new Promise<ArchData>((done) => {
      const here = () => done(archData());
      try {
        const worker = new ArchWorker();
        worker.onmessage = (event: MessageEvent<ArchData>) => {
          done(event.data);
          worker.terminate();
        };
        worker.onerror = here;
      } catch {
        here();
      }
    });
    if (this.closed) return;
    const { cols, rows } = POINTS;
    this.textures.home = dataTexture(gl, cols, rows, arch.home);
    this.textures.look = dataTexture(gl, cols, rows, arch.look, true);
    this.textures.source = dataTexture(gl, cols, rows, arch.from);
    this.textures.bricks = dataTexture(gl, this.bricks.length, ROWS, this.data);
    this.textures.before = dataTexture(gl, SWARM, SWARM, this.before);
    this.textures.after = dataTexture(gl, SWARM, SWARM, this.after);
    this.ready = true;
    if (this.still) this.finish();
    this.wake();
  }

  private paint() {
    const { gl } = this;
    this.textures.atlas ??= gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.textures.atlas);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, drawAtlas(this.lang));
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 4);
  }

  dispose() {
    this.closed = true;
    cancelAnimationFrame(this.frame);
    this.watcher.disconnect();
    document.removeEventListener('visibilitychange', this.wake);
    removeEventListener('resize', this.wake);
  }

  /* ---------- what the page can ask for ---------- */

  /** The drawings have words in them too. */
  setLang(lang: Lang) {
    if (lang === this.lang) return;
    this.lang = lang;
    if (this.textures.atlas) this.paint();
    this.wake();
  }
  setScroll(progress: number) {
    this.scroll = progress;
    if (progress > 0.04 && this.build < 1) this.hold = 9;
    this.wake();
  }
  movePointer(x: number, y: number, inside = true) {
    const box = this.canvas.getBoundingClientRect();
    this.pointer.x = ((x - box.left) / box.width) * 2 - 1;
    this.pointer.y = 1 - ((y - box.top) / box.height) * 2;
    this.pointer.inside = inside;
    this.pointer.seen ||= inside;
    this.wake();
  }
  /** Opens the brick under the pointer. Returns its memory, or null if there is none. */
  tap() {
    if (this.build < 0.98) return null;
    const { x, y } = this.onWall(this.pointer.x, this.pointer.y);
    const index = this.bricks.findIndex(
      (b) => Math.abs(b.x - x) < BRICK.w / 2 && Math.abs(b.y - y) < BRICK.h / 2,
    );
    const near = Math.hypot(x, Math.max(0, y - SPRING)) - RADIUS;
    if (index < 0 || near < RING || this.keep(x, y) < 0.3) return null;
    const memory = this.bricks[index]!.memory;
    return { index, memory };
  }
  /** Shows a memory with the ones that belong to it. */
  open(memories: number[], first?: number) {
    this.finish();
    this.reset();
    const k = this.room();
    const tall = this.view.h > this.view.w;
    const places: Place[] = tall
      ? [
          [0, 0.66, 1.72, -0.02],
          [-0.58, -0.42, 0.98, 0.04],
          [0.6, -0.52, 0.98, -0.04],
        ]
      : [
          [-0.1, 0.22, 1.02, -0.02],
          [0.84, 0.56, 0.62, 0.05],
          [0.8, -0.34, 0.64, -0.04],
          [-0.52, -0.52, 0.62, 0.04],
        ];
    const used = new Set<number>();
    const centers = memories.slice(0, places.length).map((memory, i) => {
      const [x, y, width, roll] = places[i]!;
      const index =
        i === 0 && first !== undefined ? first : this.nearest(memory, x * k, y * k, used);
      used.add(index);
      this.lift(index, x * k, y * k, (width * k) / BRICK.w, roll);
      return [x * k, y * k] as const;
    });
    this.dim.to = 0.55;
    this.busy = true;
    const [mx, my] = centers[0]!;
    const rnd = Math.random;
    this.swarm((i) => {
      if (centers.length < 2 || i % 5 === 0) return null;
      const [x, y] = centers[1 + (i % (centers.length - 1))]!;
      const t = rnd();
      const bend = 4 * t * (1 - t) * 0.12 * k;
      const wide = (rnd() + rnd() + rnd() - 1.5) * 0.007 * k;
      const away = i % 29 === 0 ? (rnd() - 0.5) * 0.16 : 0;
      return [
        lerp(mx, x, t) + wide + away,
        lerp(my, y, t) + bend + (rnd() - 0.5) * 0.005 + away,
        1.02 + away,
        i % 11 === 0 ? 0.8 : 0.5,
      ];
    });
  }
  /** Spells an answer in light above the message, photo or bill it came from. */
  answer(text: string, memory: number) {
    this.finish();
    this.reset();
    const k = this.room();
    const tall = this.view.h > this.view.w;
    const width = 900;
    const height = 220;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const c = canvas.getContext('2d', { willReadFrequently: true })!;
    let size = 190;
    const font = () =>
      `700 ${size}px "WenYuan Rounded SC", "PingFang SC", "Noto Sans SC", sans-serif`;
    c.font = font();
    size *= Math.min(1, (width - 20) / c.measureText(text).width);
    c.font = font();
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, width / 2, height / 2);
    const image = c.getImageData(0, 0, width, height).data;
    const ink: number[] = [];
    for (let i = 0; i < width * height; i++) if (image[i * 4 + 3]! > 120) ink.push(i);
    const scale = ((tall ? 2.2 : 1.72) * k) / width;
    this.swarm((i) => {
      if (i % 12 === 0 || !ink.length) return null;
      const at = ink[Math.floor(Math.random() * ink.length)]!;
      const x = ((at % width) + Math.random() - width / 2) * scale;
      const y = (height / 2 - Math.floor(at / width) - Math.random()) * scale;
      return [x, y + (tall ? 0.95 : 0.42) * k, 1.12 + (Math.random() - 0.5) * 0.02, 0.52];
    });
    this.lift(
      this.nearest(memory, 0, 0.6, new Set()),
      0,
      -0.24 * k,
      ((tall ? 1.6 : 0.92) * k) / BRICK.w,
      -0.02,
    );
    this.dim.to = 0.86;
    this.lamp.to = 0.3;
    this.busy = true;
  }
  close() {
    if (!this.busy) return;
    this.reset();
    this.busy = false;
    this.swarm(() => null);
    this.wake();
  }
  finish() {
    if (this.build >= 1) return;
    this.build = 1;
    this.lamp.to = 1;
    this.setPhase(1);
    this.wake();
  }

  /* ---------- the parts ---------- */

  private reset() {
    for (const s of this.states) s.open.to = 0;
    this.dim.to = 0;
    this.lamp.to = 1;
  }
  private setPhase(phase: 0 | 1) {
    if (this.phase === phase) return;
    this.phase = phase;
    this.events.onPhase(phase);
  }
  /** How large things in front of the wall may be. 1 is a desktop. */
  private room() {
    const { fx, dist, sx } = this.view;
    const half = (dist - 1.1) / fx;
    return clamp((half * (1 - Math.abs(sx))) / 1.2, 0.45, 1.05);
  }
  private lift(index: number, x: number, y: number, scale: number, roll: number) {
    const s = this.states[index]!;
    s.at = [x, y, 1.1, scale];
    s.roll = roll;
    s.open.to = 1;
  }
  private nearest(memory: number, x: number, y: number, used: Set<number>) {
    let best = 0;
    let least = Infinity;
    this.bricks.forEach((b, i) => {
      if (b.memory !== memory || used.has(i)) return;
      const cost =
        Math.hypot(b.x - x, b.y - y) + (this.keep(b.x, b.y) < 0.6 ? 5 : 0) + (b.y > 1.05 ? 3 : 0);
      if (cost < least) [best, least] = [i, cost];
    });
    return best;
  }
  private edges(): [number, number] {
    const wide = this.view.sx > 0.1;
    return wide ? [-2.05, 2.95] : [-2.4, 2.4];
  }
  private keep(x: number, y: number) {
    const [left, right] = this.edges();
    return step(left, left + 1.15, x) * step(right, right - 1, x) * step(1.98, 0.95, y);
  }
  private restSwarm() {
    const rnd = seeded(303);
    for (let i = 0; i < SWARM * SWARM; i++) {
      const air = i % 90 === 0;
      const z = lerp(BACK + 0.1, 1.2, rnd());
      this.rest.set(
        air
          ? [(rnd() - 0.5) * 4.4, lerp(-1, 1.5, rnd()), lerp(0.4, 1.8, rnd()), 0.35 + 0.4 * rnd()]
          : [(rnd() - 0.5) * 0.5, lerp(-0.98, -0.3, rnd() * rnd()), z, i % 9 === 0 ? 0.3 : 0],
        i * 4,
      );
    }
    this.before.set(this.rest);
    this.after.set(this.rest);
  }
  /** Sends the dust somewhere new, starting from wherever it is now. */
  private swarm(target: (i: number) => [number, number, number, number] | null) {
    const { before, after, rest, gl } = this;
    for (let i = 0; i < SWARM * SWARM; i++) {
      const lag = (((i * 0.61803) % 1) * 91.7) % 1;
      const t = eased(this.go * 1.55 - 0.55 * lag);
      const n = i * 4;
      for (let k = 0; k < 4; k++) before[n + k] = lerp(before[n + k]!, after[n + k]!, t);
      const next = target(i);
      for (let k = 0; k < 4; k++) after[n + k] = next ? next[k]! : rest[n + k]!;
    }
    this.go = 0;
    for (const [name, data] of [
      ['before', before],
      ['after', after],
    ] as const) {
      if (!this.textures[name]) continue;
      gl.bindTexture(gl.TEXTURE_2D, this.textures[name]);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SWARM, SWARM, gl.RGBA, gl.FLOAT, data);
    }
    this.wake();
  }
  /**
   * Shows each memory once, large enough to read, and a few photos far behind.
   * The other bricks start inside the card of the same memory.
   */
  private scatter() {
    const rnd = seeded(1201);
    const n = this.bricks.length;
    const { fx, fy, sx, sy } = this.view;
    const tall = this.view.h > this.view.w;
    const near = tall ? [0, 2, 1, 3, 12, 6, 10] : [0, 2, 1, 12, 3, 10, 6, 4, 13, 9, 8, 11, 7];
    const far = tall ? [7, 13, 15, 0, 6] : [15, 7, 0, 6, 13, 12, 15, 0, 7, 13];
    const at = (i: number, row: number, values: number[]) =>
      this.data.set(values, (row * n + i) * 4);
    const placed: { x: number; y: number; depth: number; memory: number; pose: number[] }[] = [];
    const place = (memory: number, front: boolean) => {
      let [x, y, depth, best] = [0, 0, 8, -Infinity];
      for (let tries = 0; tries < 400; tries++) {
        const tx = lerp(-0.84, 0.84, rnd()) * (tall ? 0.76 : 1);
        const ty = lerp(-0.86, 0.74, rnd());
        const td = front ? lerp(4.6, 5.6, rnd()) : lerp(9, 12, rnd());
        if (tall ? ty < (front ? 0.02 : -0.1) : tx < (front ? 0.04 : -0.1) && Math.abs(ty) < 0.58)
          continue;
        const room = placed.reduce(
          (least, o) => Math.min(least, Math.hypot((tx - o.x) * (fy / fx), (ty - o.y) * 1.5)),
          9,
        );
        if (room > best) [x, y, depth, best] = [tx, ty, td, room];
      }
      const size = front ? (tall ? 2 : 2.5) : 2.2;
      const pose = [((x - sx) * depth) / fx, ((y - sy) * depth) / fy, 5 - depth, size];
      placed.push({ x, y, depth, memory, pose });
    };
    for (const memory of near) place(memory, true);
    for (const memory of far) place(memory, false);
    const waiting = new Set(placed);
    this.bricks.forEach((b, i) => {
      const shown = [...waiting].find((card) => card.memory === b.memory);
      if (shown) waiting.delete(shown);
      const card = shown ?? placed.find((c) => c.memory === b.memory) ?? placed[i % placed.length]!;
      const turn = placed.indexOf(card) + 1;
      const lean = (k: number) => ((turn * k) % 1) - 0.5;
      at(i, 0, [b.x, b.y, BRICK.w, BRICK.h]);
      /* A negative size marks a brick whose card is already on the screen. */
      at(i, 1, [...card.pose.slice(0, 3), shown ? card.pose[3]! : -card.pose[3]!]);
      at(i, 2, [lean(0.618) * 0.5, lean(0.377) * 0.24, lean(0.731) * 0.34, b.order]);
      at(i, 3, [b.memory % MEMORIES, b.tone, 0, turn]);
    });
  }
  private measure() {
    const { canvas, view } = this;
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    const aspect = w / h;
    const tall = step(1.25, 0.8, aspect);
    const half = lerp(1.5, clamp(0.88 / aspect, 1.5, 2.1), tall);
    const dive = this.still ? 0 : step(0.05, 0.86, this.scroll);
    const intro = this.still ? 0 : 1 - eased(this.build);
    view.w = w;
    view.h = h;
    view.fy = (4.3 - WALL) / half;
    view.fx = view.fy / aspect;
    view.sx = lerp(clamp((aspect - 0.9) * 0.55, 0.2, 0.36), 0, tall) * (1 - dive);
    view.sy = lerp(-0.03, 0.3, tall) * (1 - dive);
    view.dist = 4.3 + intro * 0.7 - dive * 5.62;
    view.yaw = this.look.x * 0.09 * (1 - dive) - intro * 0.16;
    view.pitch = (0.02 - this.look.y * 0.035) * (1 - dive);
    view.lift = lerp(-0.04, DOOR.y - 0.06, dive);
  }
  /** The place on the wall behind a point of the screen. */
  private onWall(nx: number, ny: number) {
    const { fx, fy, sx, sy, yaw, pitch, dist, lift } = this.view;
    const turn = (v: [number, number, number]): [number, number, number] => {
      const [x, y0, z0] = v;
      const y = Math.cos(pitch) * y0 + Math.sin(pitch) * z0;
      const z = -Math.sin(pitch) * y0 + Math.cos(pitch) * z0;
      return [Math.cos(yaw) * x - Math.sin(yaw) * z, y, Math.sin(yaw) * x + Math.cos(yaw) * z];
    };
    const [ox, oy, oz] = turn([0, 0, dist]);
    const [dx, dy, dz] = turn([(nx - sx) / fx, (ny - sy) / fy, -1]);
    const t = (WALL - oz) / dz;
    return { x: ox + dx * t, y: oy + dy * t + lift };
  }

  /* ---------- the loop ---------- */

  readonly wake = () => {
    if (this.frame || this.closed || !this.ready || !this.visible || document.hidden) return;
    this.frame = requestAnimationFrame(this.tick);
  };
  private readonly tick = (now: number) => {
    this.frame = 0;
    const gap = now - this.last;
    this.last = now;
    /* On a slow device, first lower the resolution, then draw fewer and larger points. */
    if (gap < 400 && this.build > 0) {
      this.slow = gap > 26 ? this.slow + 1 : Math.max(0, this.slow - 2);
      if (this.slow > 22) {
        if (this.maxDpr > 1.25) this.maxDpr = 1.25;
        else if (this.stride < 4) this.stride *= 2;
        this.slow = 0;
      }
    }
    this.advance(Math.min(0.034, gap / 1000 || 0.016));
    this.draw();
    if (this.scroll < 0.999 && !(this.still && this.settled())) this.wake();
  };
  private settled() {
    const quiet = (s: Spring) => Math.abs(s.to - s.x) < 0.002;
    return (
      this.go >= 1 && quiet(this.dim) && quiet(this.lamp) && this.states.every((s) => quiet(s.open))
    );
  }
  private advance(dt: number) {
    this.time += this.still ? 0 : dt;
    this.hold += dt;
    if (this.build < 1 && this.hold > 2.1) {
      this.build = Math.min(1, this.build + dt / (this.hold > 8.9 ? 1.6 : 5.2));
      this.lamp.to = 1;
      if (this.build > 0.42) this.setPhase(1);
    }
    const drift = Math.min(1, dt * 3);
    this.look.x += ((this.pointer.inside ? this.pointer.x : 0) - this.look.x) * drift;
    this.look.y += ((this.pointer.inside ? this.pointer.y : 0) - this.look.y) * drift;
    this.go = Math.min(1, this.go + (this.still ? 1 : dt / 1.9));
    spring(this.lamp, dt, 2.4);
    spring(this.dim, dt, 5);
    this.measure();
    /* Until someone takes the lantern, it wanders over the wall by itself. */
    const built = step(0.9, 1, this.build);
    const own = this.pointer.inside;
    const target = own
      ? this.onWall(this.pointer.x, this.pointer.y)
      : {
          x: (this.view.sx > 0.1 ? 0.25 : 0) + 1.05 * Math.cos(this.time * 0.37),
          y: 0.72 + 0.42 * Math.sin(this.time * 0.61),
        };
    const follow = Math.min(1, dt * (own ? 14 : 2));
    this.light.x += (target.x - this.light.x) * follow;
    this.light.y += (target.y - this.light.y) * follow;
    const power = built * (this.busy ? 0.25 : 1) * step(0.3, 0.05, this.scroll);
    this.light.power += (power - this.light.power) * Math.min(1, dt * 4);
    const n = this.bricks.length;
    this.bricks.forEach((b, i) => {
      const s = this.states[i]!;
      const d = Math.hypot(b.x - this.light.x, (b.y - this.light.y) * 1.15);
      s.reveal.to = d < 0.46 && this.light.power > 0.4 && !this.busy ? 1 : 0;
      spring(s.reveal, dt, s.reveal.to > s.reveal.x ? 11 : 3.6);
      spring(s.open, dt, this.still ? 60 : 5.2);
      const r = clamp(s.reveal.x);
      const row3 = (3 * n + i) * 4;
      this.data[row3 + 2] = r;
      this.data.set(s.at, (4 * n + i) * 4);
      this.data.set([clamp(s.open.x), s.roll, 0, 0], (5 * n + i) * 4);
    });
  }
  private draw() {
    const { gl, canvas, view, programs, textures } = this;
    const dpr = Math.min(devicePixelRatio || 1, this.maxDpr);
    const w = Math.round(view.w * dpr);
    const h = Math.round(view.h * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const n = this.bricks.length;
    gl.bindTexture(gl.TEXTURE_2D, textures.bricks!);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, n, ROWS, gl.RGBA, gl.FLOAT, this.data);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const lamp = clamp(this.lamp.x, 0, 1.2);
    const [left, right] = this.edges();
    const appear = this.still ? 1 : step(0, 1.5, this.hold);
    const common = (p: (typeof programs)[keyof typeof programs]) => {
      p.use();
      gl.uniform4f(p.at('cam'), view.yaw, view.pitch, view.dist, view.lift);
      gl.uniform4f(p.at('lens'), view.fx, view.fy, view.sx, view.sy);
      gl.uniform1f(p.at('time'), this.time);
      gl.uniform1f(p.at('build'), this.build);
      gl.uniform1f(p.at('lamp'), lamp);
      gl.uniform1f(p.at('dim'), clamp(this.dim.x));
      gl.uniform1f(p.at('dpr'), dpr);
      gl.uniform1f(p.at('unit'), (view.fy * view.h) / 2);
      gl.uniform1f(p.at('appear'), appear);
      gl.uniform3f(p.at('light'), this.light.x, this.light.y, this.light.power);
      gl.uniform2f(p.at('brick'), BRICK.w, BRICK.h);
    };
    common(programs.sky);
    const e = (view.dist - BACK) as number;
    gl.uniform2f(
      programs.sky.at('door'),
      view.sx + (DOOR.x * view.fx) / e,
      view.sy + ((DOOR.y - view.lift) * view.fy) / e,
    );
    gl.uniform1f(programs.sky.at('aspect'), view.w / view.h);
    gl.uniform1f(programs.sky.at('dive'), this.still ? 0 : step(0.36, 0.5, this.scroll));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    const b = programs.brick;
    common(b);
    bind(gl, b, { bricks: textures.bricks!, atlas: textures.atlas! });
    gl.uniform2f(b.at('edge'), left, right);
    gl.uniform1f(b.at('px'), Math.max(1, Math.round(dpr * 0.6)));
    for (const backing of [1, 0]) {
      gl.uniform1f(b.at('backing'), backing);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    }

    const ground = programs.floor;
    common(ground);
    gl.uniform2f(ground.at('edge'), left, right);
    gl.uniform1f(ground.at('px'), Math.max(1, Math.round(dpr * 0.6)));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    const p = programs.point;
    if (this.build > 0) {
      common(p);
      bind(gl, p, {
        bricks: textures.bricks!,
        atlas: textures.atlas!,
        home: textures.home!,
        look: textures.look!,
        source: textures.source!,
      });
      gl.uniform1i(p.at('cols'), POINTS.cols);
      const all = POINTS.cols * POINTS.rows;
      const skip = this.build >= 1 ? BRICK_ROWS * POINTS.cols : 0;
      for (const base of [1, 0]) {
        const stride = base ? 3 * this.stride : this.stride;
        const from = Math.ceil((base ? BRICK_ROWS * POINTS.cols : skip) / stride);
        gl.uniform1f(p.at('base'), base);
        gl.uniform1i(p.at('stride'), stride);
        gl.drawArrays(gl.POINTS, from, Math.floor(all / stride) - from);
      }
    }
    const s = programs.swarm;
    common(s);
    bind(gl, s, { before: textures.before!, after: textures.after! });
    gl.uniform1i(s.at('cols'), SWARM);
    gl.uniform1f(s.at('go'), this.go);
    gl.drawArrays(gl.POINTS, 0, SWARM * SWARM);

    /* The bloom of the door, and the lantern in the visitor's hand */
    const g = programs.glow;
    common(g);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.disable(gl.DEPTH_TEST);
    const spot = (x: number, y: number, z: number, r: number, power: number, tint: number[]) => {
      gl.uniform4f(g.at('spot'), x, y, z, r);
      gl.uniform1f(g.at('power'), power);
      gl.uniform3fv(g.at('tint'), tint);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    const quiet = 1 - 0.8 * clamp(this.dim.x);
    const early = 1 - step(0.2, 0.7, this.build);
    spot(DOOR.x, DOOR.y, BACK, 1.15, lamp * (0.42 + early * 0.5) * quiet, [1, 0.62, 0.28]);
    spot(DOOR.x, DOOR.y, BACK, 0.4, lamp * (0.35 + early * 0.9) * quiet, [1, 0.9, 0.7]);
    spot(this.light.x, this.light.y, WALL + 0.1, 0.8, this.light.power * 0.2, [1, 0.7, 0.4]);
  }

  /** For screenshots: jumps to a moment and draws it. */
  still_(
    build: number,
    options: { scroll?: number; settle?: number; x?: number; y?: number } = {},
  ) {
    cancelAnimationFrame(this.frame);
    this.visible = false;
    this.hold = 1.6;
    this.build = build;
    this.setPhase(build > 0.42 ? 1 : 0);
    if (build > 0) this.lamp.to = 1;
    this.scroll = options.scroll ?? 0;
    if (options.x !== undefined) {
      this.pointer.x = options.x;
      this.pointer.y = options.y ?? 0;
      this.pointer.inside = true;
    }
    const kept = this.build;
    for (let i = 0; i < (options.settle ?? 90); i++) {
      this.hold = 1.6;
      this.advance(0.033);
      this.build = kept;
    }
    this.draw();
  }
}
