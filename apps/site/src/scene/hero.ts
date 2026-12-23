import { type Scene, type SceneTarget, wake } from '@tupa/controls';
import {
  BACK,
  BRICK,
  MEMORIES,
  POINTS,
  GROUND,
  SPRING,
  RADIUS,
  RING,
  WALL,
  archData,
  archMesh,
  wallBricks,
  type ArchData,
} from './arch';
import ArchWorker from './arch.worker?worker';
import { drawAtlas } from './atlas';
import type { Lang } from '../content';
import { bind, createProgram, dataTexture, noiseTile, type Program } from './gl';
import { Lens } from './lens';
import { calm, clamp, eased, lerp, seeded, step } from './math';
import * as S from './shaders';

const ROWS = 6;
const SWARM = 288;
/**
 * The most pixels the scene is drawn with. A dense screen shows it slightly enlarged. The cards have
 * small print and cost little. The lit stone costs a lot and is soft anyway.
 */
const PIXELS = { cards: 3e6, stone: 1.9e6 };
/** Grains leave in this many groups, in the order of their start. */
const GROUPS = 512;
/** How long the things of the first screen take to come into view, in seconds. */
const APPEAR = 1.5;
/** How far the camera turns away before the arch is built. */
const ASIDE = 0.16;
/** The arch stands by now, so the new words come, and the door behind it lights up. */
const TOGETHER = 0.62;
/** How long a grain waits for its turn, as in `prog` in shaders.ts. */
const TURN = { order: 0.6, lag: 0.23, way: 0.17 };
const DOOR = { x: 0, y: -0.72 };
const WORD = { w: 1800, h: 440 };

type Spring = { x: number; v: number; to: number };
type State = { reveal: Spring; open: Spring; at: [number, number, number, number]; roll: number };
type Place = [x: number, y: number, scale: number, roll: number];
export type HeroEvents = {
  /** 0 while the memories float, 1 once the wall is taking shape. */
  onPhase: (phase: 0 | 1) => void;
  /** The first picture is on the screen. */
  onDrawn: () => void;
  /** The things of the first screen have all come into view. */
  onShown: () => void;
};

const spring = (s: Spring, dt: number, w: number) => {
  for (let i = 0; i < 3; i++) {
    s.v += (w * w * (s.to - s.x) - 2 * w * s.v) * (dt / 3);
    s.x += s.v * (dt / 3);
  }
};

export class Hero implements Scene {
  private gl: WebGL2RenderingContext | undefined;
  private lens: Lens | undefined;
  private readonly bricks = wallBricks();
  private readonly states: State[];
  private readonly data: Float32Array;
  private programs: Record<string, Program> = {};
  private textures: Record<string, WebGLTexture> = {};
  private vao: Record<string, WebGLVertexArrayObject> = {};
  private indices = 0;
  private grains: WebGLBuffer | undefined;
  /** Where each group of grains starts in the sorted list. */
  private groups = new Uint32Array(GROUPS + 1);
  /** Uploads wait here until the stage hands over its context. */
  private jobs: ((gl: WebGL2RenderingContext) => void)[] = [];
  private arch: ArchData | undefined;
  private cards: { index: number; memory: number; bricks: number[] }[] = [];
  private word: { x: number; y: number; w: number; h: number } | null = null;
  private readonly spelled: Spring = { x: 0, v: 0, to: 0 };
  private readonly before = new Float32Array(SWARM * SWARM * 4);
  private readonly after = new Float32Array(SWARM * SWARM * 4);
  private readonly rest = new Float32Array(SWARM * SWARM * 4);
  private go = 1;
  private build = 0;
  private hold = 0;
  private wanted = 0;
  private phase: 0 | 1 = 0;
  private readonly lamp: Spring = { x: 0, v: 0, to: 0 };
  private readonly dim: Spring = { x: 0, v: 0, to: 0 };
  private readonly look = { x: 0, y: 0 };
  private readonly pointer = { x: 0.4, y: 0.2, inside: false, seen: false };
  /** How much of the full size the scene is drawn at. It drops when frames take too long. */
  private detail = 1;
  private late = 0;
  private moved = 0;
  private resting = false;
  private nap = 0;
  private readonly light = { x: 1, y: 0.5, power: 0 };
  private scroll = 0;
  private stride = 1;
  private slow = 0;
  private last = 0;
  private time = 0;
  private ready = false;
  private drawn = false;
  private busy = false;
  private closed = false;
  private frozen = false;
  private readonly still = calm();
  private view = {
    w: 1,
    h: 1,
    fx: 1,
    fy: 1,
    sx: 0,
    sy: 0,
    dist: 4.3,
    pitch: 0,
    yaw: 0,
    lift: 0,
    low: 0,
  };

  constructor(
    private readonly element: HTMLElement,
    private lang: Lang,
    private readonly events: HeroEvents,
  ) {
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
    void this.load();
  }

  private async load() {
    /* The drawings use the page font, so wait for it, but never for long. */
    const late = new Promise((done) => setTimeout(done, 2500));
    const sample = this.lang === 'zh' ? '登机牌' : 'Boarding pass';
    const fonts = [500, 600, 700].map((weight) =>
      document.fonts.load(`${weight} 40px "Tupa Rounded"`, sample),
    );
    await Promise.race([Promise.all(fonts).catch(() => undefined), late]);
    this.arch = await new Promise<ArchData>((done) => {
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
    this.jobs.push(this.fill);
    this.ready = true;
    if (this.still) this.finish();
    wake();
  }

  /** Called by the stage, again after it had to start over. */
  start(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.textures = {};
    this.lens = new Lens(gl);
    this.programs = {
      sky: createProgram(gl, S.SCREEN_V, S.SKY_F),
      brick: createProgram(gl, S.BRICK_V, S.BRICK_F),
      arch: createProgram(gl, S.ARCH_V, S.ARCH_F, ['pos', 'nor', 'more']),
      end: createProgram(gl, S.END_V, S.END_F),
      floor: createProgram(gl, S.FLOOR_V, S.FLOOR_F),
      card: createProgram(gl, S.CARD_V, S.CARD_F),
      point: createProgram(gl, S.POINT_V, S.POINT_F, ['which']),
      swarm: createProgram(gl, S.SWARM_V, S.POINT_F),
      word: createProgram(gl, S.WORD_V, S.WORD_F),
    };
    const { vertices, index } = archMesh();
    this.indices = index.length;
    this.vao = {
      none: gl.createVertexArray(),
      arch: gl.createVertexArray(),
      grains: gl.createVertexArray(),
    };
    this.textures.grain = noiseTile(gl);
    gl.bindVertexArray(this.vao.arch!);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    for (const [place, size, offset] of [
      [0, 3, 0],
      [1, 3, 12],
      [2, 4, 24],
    ] as const) {
      gl.enableVertexAttribArray(place);
      gl.vertexAttribPointer(place, size, gl.FLOAT, false, 40, offset);
    }
    gl.bindVertexArray(null);
    if (this.arch && !this.jobs.length) this.jobs.push(this.fill);
  }

  private readonly fill = (gl: WebGL2RenderingContext) => {
    const { cols, rows } = POINTS;
    const arch = this.arch!;
    this.paint(gl);
    this.sort(gl, arch);
    this.textures.home = dataTexture(gl, cols, rows, arch.home);
    this.textures.look = dataTexture(gl, cols, rows, arch.look, true);
    this.textures.source = dataTexture(gl, cols, rows, arch.from);
    this.textures.bricks = dataTexture(gl, this.bricks.length, ROWS, this.data);
    this.textures.before = dataTexture(gl, SWARM, SWARM, this.before);
    this.textures.after = dataTexture(gl, SWARM, SWARM, this.after);
  };
  /** Sorts the grains by their start, so only the ones on their way are drawn. */
  private sort(gl: WebGL2RenderingContext, { home, from }: ArchData) {
    const count = POINTS.cols * POINTS.rows;
    const group = new Uint16Array(count);
    const sizes = new Uint32Array(GROUPS + 1);
    const n = this.bricks.length;
    for (let i = 0; i < count; i++) {
      const order = this.data[(2 * n + from[i * 4]!) * 4 + 3]!;
      const lag = 0.72 * (from[i * 4 + 1]! + 0.5) + 0.28 * ((home[i * 4 + 3]! * 91.7) % 1);
      const start = (order * TURN.order + lag * TURN.lag) / (TURN.order + TURN.lag);
      group[i] = Math.min(GROUPS - 1, Math.floor(start * GROUPS));
      sizes[group[i]! + 1]!++;
    }
    for (let k = 0; k < GROUPS; k++) sizes[k + 1]! += sizes[k]!;
    this.groups = sizes.slice();
    const sorted = new Uint32Array(count);
    for (let i = 0; i < count; i++) sorted[sizes[group[i]!]!++] = i;
    gl.bindVertexArray(this.vao.grains!);
    this.grains = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.grains);
    gl.bufferData(gl.ARRAY_BUFFER, sorted, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.bindVertexArray(null);
  }
  private readonly paint = (gl: WebGL2RenderingContext) => {
    this.textures.atlas ??= gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.textures.atlas);
    const picture = drawAtlas(this.lang);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 5);
    const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  };

  dispose() {
    this.closed = true;
    clearTimeout(this.nap);
    const { gl } = this;
    if (!gl) return;
    for (const texture of Object.values(this.textures)) gl.deleteTexture(texture);
    for (const vao of Object.values(this.vao)) gl.deleteVertexArray(vao);
    this.lens?.dispose();
  }

  /* ---------- what the page can ask for ---------- */

  /** The drawings have words in them too. */
  setLang(lang: Lang) {
    if (lang === this.lang) return;
    this.lang = lang;
    if (this.textures.atlas) this.jobs.push(this.paint);
    wake();
  }
  /** `built` runs from the scattered memories to the arch, `inside` from there through the door. */
  setScroll(built: number, inside: number) {
    this.wanted = built;
    this.scroll = inside;
    this.moved = performance.now();
    wake();
  }
  movePointer(x: number, y: number, inside = true) {
    const box = this.element.getBoundingClientRect();
    this.pointer.x = ((x - box.left) / box.width) * 2 - 1;
    this.pointer.y = 1 - ((y - box.top) / box.height) * 2;
    this.pointer.inside = inside;
    this.pointer.seen ||= inside;
    this.moved = performance.now();
    wake();
  }
  /** Opens the brick under the pointer. Returns its memory, or null if there is none. */
  tap() {
    if (this.build < 0.98) return null;
    const { x, y } = this.onWall(this.pointer.x, this.pointer.y);
    const index = this.bricks.findIndex(
      (b) => Math.abs(b.x - x) < BRICK.w / 2 && Math.abs(b.y - y) < BRICK.h / 2,
    );
    const near = Math.hypot(x, Math.max(0, y - SPRING)) - RADIUS;
    if (index < 0 || near < RING - 0.02 || this.keep(x, y) < 0.3) return null;
    const memory = this.bricks[index]!.memory;
    return { index, memory };
  }
  /** Shows a memory with the ones that belong to it. */
  open(memories: number[], first?: number) {
    this.finish();
    this.reset();
    const k = this.room();
    const tall = this.view.h > this.view.w;
    /* On a small window the cards keep clear of the words. */
    const narrow = this.view.w / this.view.h < 1.45;
    const places: Place[] = tall
      ? [
          [0, 0.66, 1.72, -0.02],
          [-0.58, -0.42, 0.98, 0.04],
          [0.6, -0.52, 0.98, -0.04],
        ]
      : [
          [narrow ? 0.06 : -0.1, 0.22, narrow ? 0.94 : 1.02, -0.02],
          [0.84, 0.56, 0.62, 0.05],
          [0.8, -0.34, 0.64, -0.04],
          [narrow ? -0.2 : -0.52, narrow ? -0.54 : -0.52, 0.62, 0.04],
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
      const wide = (rnd() + rnd() + rnd() - 1.5) * 0.003 * k;
      const away = i % 29 === 0 ? (rnd() - 0.5) * 0.16 : 0;
      return [
        lerp(mx, x, t) + wide + away,
        lerp(my, y, t) + bend + (rnd() - 0.5) * 0.0025 + away,
        1.02 + away,
        0.505,
      ];
    });
  }
  /** Spells an answer in light above the message, photo or bill it came from. */
  answer(text: string, memory: number) {
    this.finish();
    this.reset();
    const k = this.room();
    const tall = this.view.h > this.view.w;
    const { w: width, h: height } = WORD;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const c = canvas.getContext('2d', { willReadFrequently: true })!;
    let size = 370;
    const font = () => `700 ${size}px "Tupa Rounded", "PingFang SC", "Noto Sans SC", sans-serif`;
    c.font = font();
    size *= Math.min(1, (width - 60) / c.measureText(text).width);
    c.font = font();
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#fff';
    c.fillText(text, width / 2, height / 2);
    const image = c.getImageData(0, 0, width, height).data;
    const ink: number[] = [];
    for (let i = 0; i < width * height; i++) if (image[i * 4 + 3]! > 150) ink.push(i);
    this.jobs.push((gl) => {
      this.textures.word ??= gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.textures.word);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    });
    const scale = ((tall ? 2.2 : 1.72) * k) / width;
    const high = (tall ? 0.95 : 0.42) * k;
    this.word = { x: 0, y: high, w: width * scale, h: height * scale };
    this.spelled.x = this.spelled.v = 0;
    this.spelled.to = 1;
    this.swarm((i) => {
      if (i % 12 === 0 || !ink.length) return null;
      const at = ink[Math.floor(Math.random() * ink.length)]!;
      const x = ((at % width) + Math.random() - width / 2) * scale;
      const y = (height / 2 - Math.floor(at / width) - Math.random()) * scale;
      return [x, y + high, 1.12 + (Math.random() - 0.5) * 0.012, 0.52];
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
    wake();
  }
  finish() {
    if (this.build >= 1) return;
    this.build = this.wanted = 1;
    this.lamp.to = 1;
    this.setPhase(1);
    wake();
  }

  /* ---------- the parts ---------- */

  private reset() {
    for (const s of this.states) s.open.to = 0;
    this.spelled.to = 0;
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
          ? [(rnd() - 0.5) * 4.4, lerp(-1, 1.5, rnd()), lerp(0.4, 1.8, rnd()), 0.35]
          : [(rnd() - 0.5) * 0.5, lerp(-0.98, -0.3, rnd() * rnd()), z, i % 9 === 0 ? 0.3 : 0],
        i * 4,
      );
    }
    this.before.set(this.rest);
    this.after.set(this.rest);
  }
  /** Sends the dust somewhere new, starting from wherever it is now. */
  private swarm(target: (i: number) => [number, number, number, number] | null) {
    const { before, after, rest } = this;
    for (let i = 0; i < SWARM * SWARM; i++) {
      const lag = (((i * 0.61803) % 1) * 91.7) % 1;
      const t = eased(this.go * 1.55 - 0.55 * lag);
      const n = i * 4;
      for (let k = 0; k < 4; k++) before[n + k] = lerp(before[n + k]!, after[n + k]!, t);
      const next = target(i);
      for (let k = 0; k < 4; k++) after[n + k] = next ? next[k]! : rest[n + k]!;
    }
    this.go = 0;
    this.jobs.push((gl) => {
      for (const [name, data] of [
        ['before', before],
        ['after', after],
      ] as const) {
        if (!this.textures[name]) continue;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.textures[name]);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SWARM, SWARM, gl.RGBA, gl.FLOAT, data);
      }
    });
    wake();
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
        /* The words of the first screen stand in the middle. */
        const [free, high] = tall ? [1, front ? 0.4 : 0.32] : front ? [0.74, 0.56] : [0.66, 0.5];
        // The camera stands a little to the side at first, which moves what is far behind.
        const seen = tx + (ASIDE * (td - 5) * fx) / td;
        if (Math.abs(seen) < free && Math.abs(ty) < high) continue;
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
    /* Each card is cut into as many strips as there are bricks made from it, first brick first. */
    this.cards = placed.map(({ memory }) => ({ index: -1, memory, bricks: [] }));
    const byOrder = this.bricks.map((_, i) => i);
    byOrder.sort((a, b) => this.bricks[a]!.order - this.bricks[b]!.order);
    for (const i of byOrder) {
      const { memory } = this.bricks[i]!;
      const least = this.cards
        .filter((card) => card.memory === memory)
        .sort((a, b) => a.bricks.length - b.bricks.length)[0];
      (least ?? this.cards[i % this.cards.length]!).bricks.push(i);
    }
    this.cards.forEach((card, turn) => {
      const { pose } = placed[turn]!;
      const lean = (k: number) => (((turn + 1) * k) % 1) - 0.5;
      card.index = card.bricks[0] ?? -1;
      card.bricks.forEach((i, k) => {
        const b = this.bricks[i]!;
        at(i, 0, [b.x, b.y, BRICK.w, BRICK.h]);
        at(i, 1, pose);
        at(i, 2, [lean(0.618) * 0.5, lean(0.377) * 0.24, lean(0.731) * 0.3, b.order]);
        at(i, 3, [b.memory % MEMORIES, b.tone, 0, turn]);
        at(i, 5, [0, 0, k / card.bricks.length, 1 / card.bricks.length]);
      });
      /* A card shows its own picture, even when a brick of another one takes grains from it. */
    });
    this.cards = this.cards.filter((card) => card.index >= 0);
    this.cards.sort(
      (a, b) => this.data[(n + a.index) * 4 + 2]! - this.data[(n + b.index) * 4 + 2]!,
    );
  }
  private measure() {
    const { element, view } = this;
    const w = element.clientWidth || 1;
    const h = element.clientHeight || 1;
    const aspect = w / h;
    const tall = step(1.25, 0.8, aspect);
    const half = lerp(1.5, clamp(1.02 / aspect, 1.5, 2.3), tall);
    const dive = this.still ? 0 : step(0.03, 0.74, this.scroll);
    const intro = this.still ? 0 : 1 - eased(this.build);
    view.w = w;
    /* On a phone the words make room for an answer, so the picture comes down a little. */
    const showing = step(0, 0.55, this.dim.x);
    view.low = tall * (1 - step(0.02, 0.3, this.scroll)) * (1 - 0.5 * showing);
    view.h = h;
    view.fy = (4.3 - WALL) / half;
    view.fx = view.fy / aspect;
    view.sx = lerp(clamp((aspect - 0.9) * 0.55, 0.2, 0.36), 0, tall) * (1 - dive);
    view.sy =
      lerp(-0.03, 0.52 - (0.38 + 0.14 * step(0.5, 0.75, aspect)) * showing, tall) * (1 - dive);
    view.dist = 4.3 + intro * 0.7 - dive * 5.86;
    view.yaw = this.look.x * 0.05 * (1 - dive) - intro * ASIDE;
    view.pitch = (0.02 - this.look.y * 0.02) * (1 - dive);
    view.lift = lerp(-0.04, DOOR.y - 0.04, dive);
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

  /** Where the lit door stands on the screen, or nothing before the arch is built. See public/arrive.js. */
  door() {
    if (this.build < 0.95 || this.scroll > 0.04) return;
    const { sx, sy, fx, fy, w, h, dist, lift } = this.view;
    const far = dist - WALL;
    const high = (y: number) => ((1 - sy - ((y - lift) * fy) / far) / 2) * h;
    const r = (RADIUS * fx * w) / far / 2;
    return { x: ((1 + sx) / 2) * w, y: high(GROUND), r, s: high(GROUND) - high(SPRING) };
  }

  /* ---------- the loop ---------- */

  /** Whether the stage has to keep drawing. */
  readonly isLive = () => {
    if (!this.ready || this.closed || this.frozen || (this.still && this.settled())) return false;
    /* With nobody moving, only the dust and the lantern drift. Half the frames are enough for that. */
    this.resting =
      !this.still &&
      this.build === this.wanted &&
      performance.now() - this.moved > 2500 &&
      this.settled();
    clearTimeout(this.nap);
    if (this.resting) this.nap = window.setTimeout(() => wake(1), 24);
    return !this.resting;
  };

  draw(gl: WebGL2RenderingContext, target: SceneTarget) {
    const now = performance.now();
    const gap = now - this.last;
    this.last = now;
    if (this.ready) for (const job of this.jobs.splice(0)) job(gl);
    /* The stage lowers the resolution on a slow device. After that, draw fewer grains. */
    if (gap < 400 && this.build > 0 && this.build < 1) {
      this.slow = gap > 28 && target.behind ? this.slow + 1 : Math.max(0, this.slow - 2);
      if (this.slow > 40 && this.stride < 4) {
        this.stride *= 2;
        this.slow = 0;
      }
    }
    this.watch(gap, target.behind);
    if (!this.frozen) this.advance(clamp(gap / 1000, 0.001, 0.034));
    if (this.ready && !this.drawn) this.rehearse(gl, target);
    this.render(gl, target);
    if (this.ready && !this.drawn) {
      this.drawn = true;
      this.events.onDrawn();
    }
  }
  /** Draws the arch once behind the loading screen, or the first scroll would wait for it. */
  private rehearse(gl: WebGL2RenderingContext, target: SceneTarget) {
    const { build } = this;
    for (this.build of [0.5, 1]) this.render(gl, target);
    this.build = build;
  }
  /** Draws the scene smaller when the graphics chip falls behind, before anyone notices a stutter. */
  private watch(gap: number, behind: boolean) {
    if (this.resting || gap > 400) return;
    this.late = gap > 21 && behind ? this.late + 1 : Math.max(0, this.late - 0.5);
    if (this.late < 10 || this.detail < 0.6) return;
    this.detail *= 0.82;
    this.late = -10;
  }
  private settled() {
    const quiet = (s: Spring) => Math.abs(s.to - s.x) < 0.002;
    return (
      this.go >= 1 &&
      quiet(this.dim) &&
      quiet(this.lamp) &&
      quiet(this.spelled) &&
      this.states.every((s) => quiet(s.open))
    );
  }
  private advance(dt: number) {
    this.time += this.still ? 0 : dt;
    if (this.hold < APPEAR && this.hold + dt >= APPEAR) this.events.onShown();
    this.hold += dt;
    /* The arch follows the scroll in both directions. A wheel moves in steps, so it is eased. */
    const wanted = this.still || this.busy ? 1 : this.wanted;
    this.build += (wanted - this.build) * Math.min(1, dt * 7);
    if (Math.abs(wanted - this.build) < 0.0008) this.build = wanted;
    if (!this.busy) this.lamp.to = this.build > 0.004 ? 1 : 0;
    this.setPhase(this.build > TOGETHER ? 1 : 0);
    const drift = Math.min(1, dt * 3);
    this.look.x += ((this.pointer.inside ? this.pointer.x : 0) - this.look.x) * drift;
    this.look.y += ((this.pointer.inside ? this.pointer.y : 0) - this.look.y) * drift;
    this.go = Math.min(1, this.go + (this.still ? 1 : dt / 1.9));
    spring(this.lamp, dt, 6);
    spring(this.dim, dt, 5);
    if (this.go > 0.62 || this.spelled.to === 0) spring(this.spelled, dt, this.spelled.to ? 4 : 9);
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
      s.reveal.to = d < 0.34 && this.light.power > 0.4 && !this.busy ? 1 : 0;
      spring(s.reveal, dt, s.reveal.to > s.reveal.x ? 7 : 3);
      spring(s.open, dt, this.still ? 60 : 5.2);
      const r = clamp(s.reveal.x);
      const row3 = (3 * n + i) * 4;
      this.data[row3 + 2] = r;
      this.data.set(s.at, (4 * n + i) * 4);
      this.data[(5 * n + i) * 4] = clamp(s.open.x);
      this.data[(5 * n + i) * 4 + 1] = s.roll;
    });
  }
  /** How much of a card has already turned into bricks. */
  private taken(bricks: number[]) {
    const sum = bricks.reduce(
      (all, i) => all + clamp((this.build - this.bricks[i]!.order * 0.6) / 0.23),
      0,
    );
    return sum / Math.max(1, bricks.length);
  }
  private render(gl: WebGL2RenderingContext, target: SceneTarget) {
    const { view, programs, textures, vao } = this;
    const [, , fullW, fullH] = target.viewport;
    const size =
      Math.min(1, Math.sqrt((this.build > 0 ? PIXELS.stone : PIXELS.cards) / (fullW * fullH))) *
      this.detail;
    const w = Math.round(fullW * size);
    const h = Math.round(fullH * size);
    const lens = this.lens!;
    lens.open(w, h);
    const n = this.bricks.length;
    // The light comes on as the arch closes, and goes out with it on the way back.
    const lamp = clamp(this.lamp.x, 0, 1.2) * step(0.5, 0.84, this.build);
    const [left, right] = this.edges();
    const appear = this.still ? 1 : step(0, APPEAR, this.hold);
    const dim = clamp(this.dim.x);
    const far = view.dist - BACK;
    const door = [
      view.sx + (DOOR.x * view.fx) / far,
      view.sy + ((DOOR.y - view.lift) * view.fy) / far,
    ] as const;
    const dive = this.still ? 0 : step(0.56, 0.68, this.scroll);
    const spelled = clamp(this.spelled.x);
    gl.activeTexture(gl.TEXTURE0 + 7);
    gl.bindTexture(gl.TEXTURE_2D, textures.grain!);
    const on = (name: string) => {
      const p = programs[name]!;
      p.use();
      gl.uniform4f(p.at('cam'), view.yaw, view.pitch, view.dist, view.lift);
      gl.uniform4f(p.at('lens'), view.fx, view.fy, view.sx, view.sy);
      gl.uniform4f(p.at('lens2'), door[0], door[1], view.w / view.h, dive);
      gl.uniform3f(p.at('eye'), Math.sin(-view.yaw) * view.dist, view.lift, view.dist);
      gl.uniform2f(p.at('screen'), w, h);
      gl.uniform1i(p.at('grain'), 7);
      gl.uniform2f(p.at('edge'), left, right);
      gl.uniform2f(p.at('brick'), BRICK.w, BRICK.h);
      gl.uniform3f(p.at('light'), this.light.x, this.light.y, this.light.power);
      gl.uniform1f(p.at('time'), this.time);
      gl.uniform1f(p.at('build'), this.build);
      gl.uniform1f(p.at('lamp'), lamp);
      gl.uniform1f(p.at('dim'), dim);
      gl.uniform1f(p.at('appear'), appear);
      gl.uniform1f(p.at('spelled'), spelled);
      gl.uniform1f(p.at('unit'), (view.fy * h) / 2);
      return p;
    };
    const solid = (yes: boolean) => gl.depthMask(yes);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(vao.none!);
    const sky = () => {
      on('sky');
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    /* A finished wall hides most of the sky, so that comes last and only fills the gaps. */
    const finished = this.build >= 1 && textures.bricks !== undefined;
    solid(false);
    if (!finished) sky();
    if (textures.bricks) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, textures.bricks);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, n, ROWS, gl.RGBA, gl.FLOAT, this.data);
      const pictures = { bricks: textures.bricks, atlas: textures.atlas! };
      const card = (index: number, opened: number, shadow: number, front: number) => {
        const p = programs.card!;
        gl.uniform1i(p.at('which'), index);
        gl.uniform1f(p.at('opened'), opened);
        gl.uniform1f(p.at('shadow'), shadow);
        gl.uniform1f(p.at('front'), front);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      };
      const afloat = this.build < 1 ? this.cards : [];
      const isBehind = (index: number) => this.data[(n + index) * 4 + 2]! < WALL;
      const drawCards = (behind: boolean) => {
        const cards = afloat.filter((c) => isBehind(c.index) === behind);
        if (!cards.length) return;
        bind(gl, on('card'), pictures);
        for (const c of cards) {
          const front = this.taken(c.bricks);
          if (front < 1) card(c.index, 0, 0, front);
        }
      };
      drawCards(true);
      if (this.build > 0 || lamp > 0.01) {
        solid(true);
        on('end');
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      if (this.build > 0) {
        gl.bindVertexArray(vao.arch!);
        on('arch');
        gl.drawElements(gl.TRIANGLES, this.indices, gl.UNSIGNED_SHORT, 0);
        gl.bindVertexArray(vao.none!);
        bind(gl, on('brick'), pictures);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
        on('floor');
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        solid(false);
        if (finished) sky();
      }
      drawCards(false);
      if (this.build > 0 && this.build < 1) {
        const p = on('point');
        bind(gl, p, {
          ...pictures,
          home: textures.home!,
          look: textures.look!,
          source: textures.source!,
        });
        gl.uniform1i(p.at('cols'), POINTS.cols);
        gl.uniform1i(p.at('stride'), this.stride);
        const all = TURN.order + TURN.lag;
        const at = (time: number) => clamp(Math.floor((time / all) * GROUPS), 0, GROUPS);
        const first = this.groups[at(this.build - TURN.way) - 1] ?? 0;
        const last = this.groups[Math.min(GROUPS, at(this.build) + 1)]!;
        gl.bindVertexArray(vao.grains!);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.grains!);
        gl.vertexAttribIPointer(0, 1, gl.UNSIGNED_INT, 4 * this.stride, first * 4);
        gl.drawArrays(gl.POINTS, 0, Math.floor((last - first) / this.stride));
        gl.bindVertexArray(vao.none!);
      }
      const dust = (bright: boolean) => {
        const p = on('swarm');
        bind(gl, p, { before: textures.before!, after: textures.after! });
        gl.uniform1i(p.at('cols'), SWARM);
        gl.uniform1f(p.at('go'), this.go);
        gl.drawArrays(gl.POINTS, 0, bright ? SWARM * SWARM : 0);
      };
      if (lamp > 0.01) dust(true);
      const opened = this.states.flatMap((s, i) => (s.open.x > 0.004 ? [i] : []));
      if (opened.length) {
        bind(gl, on('card'), pictures);
        gl.disable(gl.DEPTH_TEST);
        opened.sort((a, b) => this.states[a]!.at[3] - this.states[b]!.at[3]);
        for (const index of opened) {
          card(index, 1, 1, 0);
          card(index, 1, 0, 0);
        }
      }
      if (this.word && textures.word && spelled > 0.002) {
        const p = on('word');
        bind(gl, p, { word: textures.word });
        gl.disable(gl.DEPTH_TEST);
        gl.uniform4f(p.at('place'), this.word.x, this.word.y, this.word.w, this.word.h);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
    lens.close(target, {
      glow: lamp > 0.004,
      door,
      beat: this.still ? 0 : Math.floor(this.time * 14) % 61,
      day: this.still ? step(0.6, 0.9, this.scroll) : step(0.7, 0.94, this.scroll),
      low: this.view.low,
      flood: this.still ? 0 : step(0.5, 0.69, this.scroll),
      shafts: 0.05 * lamp * (1 - 0.7 * dim) * (1 - dive),
    });
  }

  /** For screenshots: jumps to a moment and draws it. */
  still_(
    build: number,
    options: { scroll?: number; settle?: number; x?: number; y?: number } = {},
  ) {
    this.frozen = true;
    this.hold = 1.6;
    this.build = this.wanted = build;
    this.setPhase(build > TOGETHER ? 1 : 0);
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
    wake();
  }
}
