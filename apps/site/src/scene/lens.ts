/* The camera: a high range picture with smooth edges, then bloom, shafts of light and fine grain. */
import type { SceneTarget } from '@tupa/controls';
import { bind, createProgram, type Program } from './gl';
import * as S from './shaders';

type Plate = { t: WebGLTexture; f: WebGLFramebuffer; w: number; h: number };
const LEVELS = 5;

export class Lens {
  private readonly down: Program;
  private readonly up: Program;
  private readonly rays: Program;
  private readonly final: Program;
  private readonly format: number;
  private readonly samples: number;
  private readonly vao: WebGLVertexArrayObject;
  private film: { f: WebGLFramebuffer; color: WebGLRenderbuffer; depth: WebGLRenderbuffer } | null =
    null;
  private picture: Plate | null = null;
  private shaft: Plate | null = null;
  private plates: Plate[] = [];
  private w = 0;
  private h = 0;

  constructor(private readonly gl: WebGL2RenderingContext) {
    const high = gl.getExtension('EXT_color_buffer_float') !== null;
    /* No alpha is needed, and half the memory means half the traffic. */
    this.format = high ? gl.R11F_G11F_B10F : gl.RGBA8;
    this.samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
    this.down = createProgram(gl, S.SCREEN_V, S.DOWN_F);
    this.up = createProgram(gl, S.SCREEN_V, S.UP_F);
    this.rays = createProgram(gl, S.SCREEN_V, S.RAYS_F);
    this.final = createProgram(gl, S.SCREEN_V, S.FINAL_F);
    this.vao = gl.createVertexArray();
  }
  private plate(w: number, h: number): Plate {
    const { gl } = this;
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, this.format, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, f, w, h };
  }
  private drop() {
    const { gl } = this;
    for (const plate of [this.picture, this.shaft, ...this.plates]) {
      if (!plate) continue;
      gl.deleteTexture(plate.t);
      gl.deleteFramebuffer(plate.f);
    }
    if (this.film) {
      gl.deleteFramebuffer(this.film.f);
      gl.deleteRenderbuffer(this.film.color);
      gl.deleteRenderbuffer(this.film.depth);
    }
    this.film = this.picture = this.shaft = null;
    this.plates = [];
  }
  private size(w: number, h: number) {
    if (w === this.w && h === this.h) return;
    [this.w, this.h] = [w, h];
    this.drop();
    const { gl } = this;
    const f = gl.createFramebuffer();
    const color = gl.createRenderbuffer();
    const depth = gl.createRenderbuffer();
    /* A dense screen needs fewer samples for the same smooth edge. */
    const samples = w * h > 2.4e6 ? Math.min(2, this.samples) : this.samples;
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    for (const [buffer, format, place] of [
      [color, this.format, gl.COLOR_ATTACHMENT0],
      [depth, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT],
    ] as const) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, place, gl.RENDERBUFFER, buffer);
    }
    this.film = { f, color, depth };
    this.picture = this.plate(w, h);
    for (let i = 1; i <= LEVELS; i++)
      this.plates.push(this.plate(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
    this.shaft = this.plate(Math.max(2, w >> 2), Math.max(2, h >> 2));
  }
  /** Everything drawn after this lands on the film. */
  open(w: number, h: number) {
    this.size(w, h);
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.film!.f);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.SCISSOR_TEST);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }
  /** Develops the film onto the page. */
  close(
    target: SceneTarget,
    look: {
      door: readonly [number, number];
      beat: number;
      day: number;
      shafts: number;
      flood: number;
      low: number;
      /** Whether anything is bright enough to shine. */
      glow: boolean;
    },
  ) {
    const { gl, w, h, plates } = this;
    const picture = this.picture!;
    const shaft = this.shaft!;
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.film!.f);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, picture.f);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    const onto = (plate: Plate) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, plate.f);
      gl.viewport(0, 0, plate.w, plate.h);
    };
    const paint = () => gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (look.glow) this.shine(look.door, onto, paint);
    /* The page behind shows through as the day comes. */
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.viewport(...target.viewport);
    this.final.use();
    bind(gl, this.final, { picture: picture.t, bloom: plates[0]!.t, rays: shaft.t });
    gl.uniform1f(this.final.at('beat'), look.beat);
    gl.uniform1f(this.final.at('glow'), look.glow ? 1 : 0);
    gl.uniform1f(this.final.at('day'), look.day);
    gl.uniform1f(this.final.at('shafts'), look.shafts);
    gl.uniform1f(this.final.at('flood'), look.flood);
    gl.uniform1f(this.final.at('low'), look.low);
    paint();
  }
  private shine(door: readonly [number, number], onto: (plate: Plate) => void, paint: () => void) {
    const { gl, plates } = this;
    const shaft = this.shaft!;
    this.down.use();
    let from = this.picture!;
    plates.forEach((plate, i) => {
      onto(plate);
      bind(gl, this.down, { from: from.t });
      /* The first step goes straight to a quarter of the size, so its samples lie further apart. */
      const apart = i === 0 ? 2 : 1;
      gl.uniform2f(this.down.at('texel'), apart / from.w, apart / from.h);
      gl.uniform1f(this.down.at('first'), i === 0 ? 1 : 0);
      paint();
      from = plate;
    });
    this.rays.use();
    onto(shaft);
    bind(gl, this.rays, { from: plates[1]!.t });
    gl.uniform2f(this.rays.at('door'), door[0] / 2 + 0.5, door[1] / 2 + 0.5);
    paint();
    this.up.use();
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = plates.length - 1; i > 0; i--) {
      const small = plates[i]!;
      onto(plates[i - 1]!);
      bind(gl, this.up, { from: small.t });
      gl.uniform2f(this.up.at('texel'), 1 / small.w, 1 / small.h);
      gl.uniform1f(this.up.at('power'), 1);
      paint();
    }
  }
  dispose() {
    this.drop();
    this.gl.deleteVertexArray(this.vao);
  }
}
