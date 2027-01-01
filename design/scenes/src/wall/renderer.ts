import { palette } from '../palettes';

/** What is in an opening. The same one is the same object at every build. */
export type View =
  /** What one sees through the window, 1.5 times as tall as wide. */
  | { kind: 'sight'; from: HTMLImageElement }
  /** Someone, in their own colors. */
  | { kind: 'figure'; from: HTMLCanvasElement };
/** How the shader tells them apart: it adds the number of the place on the sheet. */
const KINDS = { sight: 0, figure: 100 };

/** An arched opening in the wall, in CSS pixels from the top left corner of the canvas. */
export interface Opening {
  /** The middle. */
  x: number;
  bottom: number;
  width: number;
  height: number;
}
export interface Plan {
  width: number;
  height: number;
  /** The wall without its crumbling rim. It always stands on `bottom`. */
  wall: { left: number; right: number; top: number; bottom: number };
  /** How far the wall crumbles into the page. */
  rim: number;
  openings: readonly Opening[];
  /** What is in each opening, and nothing for one that is empty. */
  views?: readonly (View | undefined)[];
  /** Quiet courses of stone behind words: top and height. */
  bands: readonly (readonly [number, number])[];
  /** Whether a door hangs in the first opening. */
  door: boolean;
}

export const MOST = 20;
const BANDS = 6;
/** A picture behind an opening is this much taller than wide. */
const TALL = 1.5;
/** All pictures lie on one sheet, in rows of `COLUMNS`. */
const COLUMNS = 5;
const ROWS = MOST / COLUMNS;
const TILE = { width: 320, height: 320 * TALL };

const STONE_VERTEX = `#version 300 es
in vec2 at; void main() { gl_Position = vec4(at, 0., 1.); }`;

// Each pixel takes the color of the nearest of the grains around it, so edges crumble and nothing is flat.
const STONE = `#version 300 es
precision highp float;
uniform float dpr, high, night, rim, ajar, hangs;
uniform int count, courses; uniform highp sampler2D views; uniform float seen, ledge, view[${MOST}], lift[${MOST}], bright[${MOST}];
uniform vec4 wall, box[${MOST}]; uniform vec2 state[${MOST}], band[${BANDS}];
uniform vec3 deep, mid, pale, ember, glow;
out vec4 o;
vec3 rand(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yzz) * q.zyx);
}
vec3 shade(float tone, float warm) {
  vec3 cool = tone < .5 ? mix(deep, mid, smoothstep(0., .5, tone)) : mix(mid, pale, (tone - .5) * 2.);
  return mix(mix(cool, ember, smoothstep(.04, .42, warm)), glow, smoothstep(.45, .92, warm));
}
float stones(vec2 p, vec2 size) {
  float row = floor(p.y / size.y), shift = mod(row, 2.) * .5, col = floor(p.x / size.x + shift);
  vec2 f = vec2((p.x / size.x + shift - col) * size.x, p.y - row * size.y);
  float seam = min(min(f.x, size.x - f.x), min(f.y, size.y - f.y));
  return (rand(vec2(row, col) + 5.).x - .5) * .07 + (seam < .8 ? -.1 : seam < 1.8 && f.y > size.y * .5 ? .045 : 0.);
}
/**
 * A place on the sheet, for a picture that is so wide on the screen. It stays clear of the pictures
 * beside it. How fine it is must be said, because at the edge of an opening the guess goes wrong.
 */
vec4 sheet(float slot, vec2 at, float wide) {
  vec2 from = (vec2(mod(slot, ${COLUMNS}.), floor(slot / ${COLUMNS}.)) + clamp(at, .004, .996)) / vec2(${COLUMNS}., ${ROWS}.);
  return textureLod(views, from, max(0., log2(${TILE.width}. / (wide * dpr))));
}
/** What lies behind an opening, in its own colors. The lamp brings it closer and into the light. */
vec3 beyond(vec4 b, vec2 p, float lamp, float near, float clear, float slot, float deepness) {
  // It fits between the two sides and under the arch, so that nothing is lost. What is beside it goes on.
  float wide = min(b.z - deepness * 1.6, (b.w - deepness) / ${(TALL * 0.94).toFixed(2)}) * (1. + .07 * max(near, smoothstep(.8, 1., lamp)));
  vec2 at = clamp(vec2((p.x - b.x) / wide + .5, 1. - (b.y - p.y) / wide / ${TALL.toFixed(1)}), .01, .99);
  vec3 color = sheet(slot, at, wide).rgb;
  // Where nothing in it shines, a window looks closed until its lamp is on.
  return color * mix(mix(.3, .9, clear), 1.04, smoothstep(0., .8, lamp)) * (1. - .1 * night);
}
/** Someone at the window. */
vec4 figure(vec2 at, float slot, float wide) {
  if (at.x < 0. || at.x > 1. || at.y < 0. || at.y > 1.) return vec4(0.);
  return sheet(slot, vec2(at.x, at.y / ${TALL.toFixed(1)}), wide);
}
/** Below zero inside. */
float arch(vec4 b, vec2 p) {
  float r = b.z * .5, spring = b.y - b.w + r, dx = abs(p.x - b.x);
  return p.y < spring ? length(vec2(dx, p.y - spring)) - r : max(dx - r, p.y - b.y);
}
void main() {
  vec2 here = vec2(gl_FragCoord.x, high - gl_FragCoord.y) / dpr, cell = floor(here / 1.15);
  vec2 p = here; vec3 r = vec3(.5); float best = 9.;
  for (int j = -1; j < 2; j++) for (int i = -1; i < 2; i++) {
    vec2 c = cell + vec2(i, j); vec3 q = rand(c); vec2 g = (c + q.xy) * 1.15;
    float d = distance(g, here); if (d < best) { best = d; p = g; r = rand(c + 71.7); }
  }
  vec2 off = vec2(max(wall.x - p.x, p.x - wall.y), wall.z - p.y);
  float out_ = max(off.x, off.y) > 0. ? length(max(off, 0.)) : 0.;
  float keep = pow(1. - clamp(out_ / rim, 0., 1.), 2.1);
  if (r.z > keep || here.y > wall.w || (keep < 1. && best > .62 + keep * .5)) discard;
  float near = 1e4; int who = 0;
  for (int i = 0; i < count; i++) { float d = arch(box[i], p); if (d < near) { near = d; who = i; } }
  vec4 b = box[who]; float lamp = state[who].x, heap = state[who].y;
  vec3 sight = vec3(0.); float open = 0.;
  float tone, warm = 0., up = (b.y - p.y) / b.w, side = (p.x - b.x) / (b.z * .5);
  float ring = clamp(b.z * .055, 3.5, 9.), deepness = clamp(b.z * .11, 6., 24.);
  if (near > 0.) {
    tone = .31 + .09 * smoothstep(wall.w, wall.z, p.y);
    bool quiet = false; float line = 0., ends = smoothstep(0., 36., min(p.x - wall.x, wall.y - p.x));
    for (int i = 0; i < courses; i++) if (p.y > band[i].x && p.y < band[i].x + band[i].y) {
      quiet = true; line = min(p.y - band[i].x, band[i].x + band[i].y - p.y);
    }
    if (near < ring) tone += .15 + (near < 1.3 && p.y < b.y - 1. ? .16 : 0.) - (near > ring - 1.2 ? .16 : 0.);
    else {
      tone += stones(vec2(p.x - wall.x + 400., wall.w - p.y), vec2(46., 22.));
      if (quiet) tone = mix(tone, .2, ends * smoothstep(0., 3., line));
    }
    warm = lamp * .3 * exp(-near / 16.) * (hangs > .5 ? 1. : .3 + .7 * exp(-max(up, 0.) * 2.2)) * (quiet && near > ring ? .25 : 1.);
  } else {
    // The thickness of the wall shows on the side that looks at us from the middle of the page.
    float depth = p.y < b.y - b.w + b.z * .5 ? -near : b.z * .5 - abs(p.x - b.x);
    if (depth < deepness * (.55 + .45 * abs(side)) ) {
      float k = depth / deepness; tone = .34 - .16 * k + (depth < 1.2 ? .24 : 0.);
      warm = lamp * (.3 + .34 * k) * (hangs > .5 ? 1. : .25 + .75 * exp(-up * 2.6)) + heap * .16 * exp(-up * 5.);
    } else {
      // Behind a lit one stands green stone, darker to the upper right, with the light on its ground.
      float pool = pow(max(0., 1. - length(vec2(side * .6, up * 1.25))), 1.35);
      float light = hangs > .5 ? .95 - .4 * up - .12 * side * side : .5 * pool;
      tone = .07 + .05 * (1. - up) + (hangs > .5 ? 0. : lamp * (.3 - .13 * up - .06 * side));
      warm = lamp * light + (1. - lamp) * heap * (.15 * exp(-up * 8. - side * side * 1.6) + .09 * exp(-up * 3.));
      if (view[who] >= 0. && view[who] < 100.) {
        // A step of stone holds the lights, so that they never cover what is behind them.
        if (up < ledge) { tone = .2 + .06 * (1. - side * side) + (up > ledge - 2.4 / b.w ? .2 : 0.); warm *= .8; }
        // Finer than the stone, and darker where the thickness of the wall keeps the light away.
        sight = beyond(b - vec4(0., ledge * b.w, 0., ledge * b.w), mix(here, p, .55), lamp, lift[who], bright[who], view[who], deepness) * mix(.7, 1., smoothstep(0., 7., depth - deepness * (.55 + .45 * abs(side))));
        open = up < ledge ? 0. : seen;
      } else if (view[who] >= 100.) {
        float size = min(b.z - deepness * 2.4, b.w * .62); vec2 at = vec2(p.x - b.x, p.y - b.y) / size + vec2(.5, .99);
        vec4 it = figure(at, view[who] - 100., size);
        sight = it.rgb / max(it.a, .01) * mix(vec3(.5), mix(vec3(.94, .97, 1.), vec3(1.1, .94, .76), smoothstep(.3, 1., at.y)), lamp);
        open = it.a * seen;
      }
      if (hangs > .5) {
        // The door turns on its left hinge. The wider it stands open, the narrower it looks.
        float inner = b.z * .5 - deepness * .9, x = p.x - b.x + inner, turn = ajar * 1.36;
        float wide = 2. * inner * cos(turn), far = 1. - .1 * sin(turn) * clamp(x / wide, 0., 1.);
        float top = (p.y - (b.y - b.w)) , slope = (1. - far) * b.w;
        if (x < wide && top > slope) {
          float u = x / wide, plank = fract(u * 5.);
          tone = .36 - .16 * sin(turn) + (plank < .035 / max(cos(turn), .2) ? -.2 : 0.) + (rand(vec2(floor(u * 5.), 3.)).x - .5) * .08;
          float iron = min(abs(up - .22), abs(up - .66)); if (iron < .016) tone = .1;
          if (length(vec2((u - .86) * wide, p.y - b.y + b.w * .44)) < 5.) { tone = .75; warm = .5; }
          else warm = lamp * (.08 + .5 * smoothstep(.93, 1., u)) + .05 * lamp;
          if (abs(x - wide) < 2.) { tone = .7; warm = lamp * .6; }
        } else warm *= .35 + .65 * smoothstep(0., .25, ajar);
      }
    }
  }
  tone -= night * .05;
  float grain = (r.y - .5) * mix(.12, .07, smoothstep(.1, .6, warm));
  float glint = step(.988, r.x) * (1. - warm) * .13 * smoothstep(.12, .5, tone);
  vec3 color = mix(shade(clamp(tone + glint, 0., 1.), clamp(warm, 0., 1.)), sight, open);
  o = vec4(color * (1. + grain), 1.);
}`;

const LIGHT_VERTEX = `#version 300 es
in vec4 at; in vec2 way; in float tall; uniform vec2 page; uniform float dpr, time;
uniform float bright[${MOST}];
out float glows, box; out vec2 half_;
void main() {
  int id = int(way.x); float t = clamp((time - way.y) / .7, 0., 1.), rise = 1. - pow(1. - t, 3.);
  // It grows out of the sill.
  float high = max(.001, tall * rise);
  half_ = vec2(at.z, high) * .5 * dpr; box = high * dpr + 14. * dpr;
  vec2 middle = vec2(at.x, at.y - high * .5);
  gl_Position = vec4(middle / page * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
  glows = step(.0001, t) * mix(.22, 1., smoothstep(0., .08, bright[id] * 1.08 - at.w));
  gl_PointSize = box;
}`;
// A slip of light with a round top, like the door of the house, and a soft halo around it.
const LIGHT = `#version 300 es
precision highp float; in float glows, box; in vec2 half_;
uniform vec3 ember, glow; uniform float dpr; out vec4 o;
void main() {
  vec2 p = (gl_PointCoord - .5) * box; float r = half_.x;
  float top = p.y + half_.y - r;
  float d = top < 0. ? length(vec2(p.x, top)) - r : max(abs(p.x) - r, p.y - half_.y);
  float core = clamp(.5 - d, 0., 1.), up = clamp(.5 - p.y / (2. * half_.y), 0., 1.);
  float halo = .2 * pow(max(0., 1. - max(d, 0.) / (7. * dpr)), 3.);
  vec3 tint = mix(mix(ember, glow, .78), glow, smoothstep(0., .8, 1. - up));
  float a = max(core, halo) * glows; o = vec4(mix(ember, tint, core) * a, a);
}`;

const rgb = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);

/** The part of an opening that the lights may fill, so that the icon above them stays free. */
const FULL = 0.31;

/**
 * Where each light stands. They are small windows in even rows, from the sill up, in the middle of
 * the opening. Few are large, many are fine, and each is one thing. Past what the eye can tell apart
 * the opening is simply full, and the number stands below in words.
 */
export function lightsOf({ x, bottom, width, height }: Opening, things: number) {
  if (!things) return { size: 0, tall: 0, lights: [] };
  const inner = width * 0.64;
  const room = height * FULL;
  const rise = 1.3;
  let step = 7.5;
  const inLine = () => Math.max(1, Math.floor(inner / step));
  while (step > 1 && Math.ceil(things / inLine()) * step * rise > room) step *= 0.96;
  const count = Math.min(things, inLine() * Math.max(1, Math.floor(room / (step * rise))));
  // No line holds a single light at its end: the lines share them.
  const rows = Math.ceil(count / inLine());
  const line = Math.ceil(count / rows);
  const lights = Array.from({ length: count }, (_, at) => {
    const row = Math.floor(at / line);
    const inRow = Math.min(line, count - row * line);
    return {
      x: x + ((at % line) - (inRow - 1) / 2) * step,
      y: bottom - Math.max(2, step * 0.5) - row * step * rise,
    };
  });
  return { size: step * 0.54, tall: step * 0.8, lights };
}

/**
 * How much of each opening the step takes that holds the lights. It is the same everywhere on a wall,
 * and no higher than the most lights need.
 */
export function stepOf(openings: readonly Opening[], counts: readonly number[]) {
  const tops = openings.map((opening, at) => {
    const { tall, lights } = lightsOf(opening, counts[at] ?? 0);
    const last = lights.at(-1);
    return last ? (opening.bottom - last.y + tall + 3) / opening.height : 0;
  });
  return Math.max(0, ...tops);
}

export interface Look {
  /** From 0 to 1 for each opening. */
  lamps: readonly number[];
  /** The share of its lights that shine. The others are there, and stay dim. */
  bright: readonly number[];
  /** How far the door is open. */
  ajar: number;
}

const compile = (gl: WebGL2RenderingContext, vertex: string, fragment: string) => {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(program) ?? 'The wall could not be drawn.');
  const known = new Map<string, WebGLUniformLocation | null>();
  return {
    program,
    at: (name: string) => {
      if (!known.has(name)) known.set(name, gl.getUniformLocation(program, name));
      return known.get(name)!;
    },
  };
};

const pad = (values: readonly number[], length: number) =>
  Float32Array.from({ length }, (_, at) => values[at] ?? 0);

/**
 * Draws a wall of stone grain with lit openings. It draws only while something in it changes, and
 * stands still otherwise, so an open page costs nothing.
 */
export function createWall(canvas: HTMLCanvasElement, calm: () => boolean) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: true });
  if (!gl) return;
  const stone = compile(gl, STONE_VERTEX, STONE);
  const light = compile(gl, LIGHT_VERTEX, LIGHT);
  const buffer = (data: Float32Array<ArrayBuffer>) => {
    const made = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, made);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    return made;
  };
  const read = (program: WebGLProgram, name: string, size: number, stride = 0, from = 0) => {
    const at = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride, from);
  };
  const walls = gl.createVertexArray();
  gl.bindVertexArray(walls);
  buffer(new Float32Array([-1, -1, 3, -1, -1, 3]));
  read(stone.program, 'at', 2);
  const lights = gl.createVertexArray();

  const texture = gl.createTexture();
  /** The kind and the place on the sheet of each view, or -1. */
  let slots: number[] = [];
  let drawn: readonly (View | undefined)[] = [];
  const setViews = (views: readonly (View | undefined)[]) => {
    if (views.length === drawn.length && views.every((view, at) => view === drawn[at])) return;
    drawn = views;
    slots = views.map((view, at) => (view && at < MOST ? KINDS[view.kind] + at : -1));
    const sheet = document.createElement('canvas');
    Object.assign(sheet, { width: TILE.width * COLUMNS, height: TILE.height * ROWS });
    const pen = sheet.getContext('2d')!;
    views.slice(0, MOST).forEach((view, at) => {
      const { width, height } = TILE;
      const [x, y] = [(at % COLUMNS) * width, Math.floor(at / COLUMNS) * height];
      if (!view) return;
      pen.drawImage(view.from, x, y, width, view.kind === 'sight' ? height : width);
    });
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    now.seen = 0;
  };

  let plan: Plan | undefined;
  let lifted = -1;
  let count = 0;
  let falls = 0;
  let heaps: number[] = [];
  let step = 0;
  let dark = false;
  let to: Look = { lamps: [], bright: [], ajar: 0 };
  let now = {
    lamps: new Float32Array(MOST),
    bright: new Float32Array(MOST),
    ajar: 0,
    seen: 0,
    lifts: new Float32Array(MOST),
  };
  let time = 0;
  let last = 0;
  let frame = 0;

  const draw = () => {
    if (!plan) return;
    const dpr = Math.min(2, Math.max(1.5, devicePixelRatio || 1));
    const [width, height] = [Math.round(plan.width * dpr), Math.round(plan.height * dpr)];
    if (canvas.width !== width || canvas.height !== height)
      Object.assign(canvas, { width, height });
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const states = new Float32Array(MOST * 2);
    for (let at = 0; at < MOST; at++) {
      states[at * 2] = now.lamps[at]!;
      states[at * 2 + 1] = heaps[at] ? Math.min(1, time / 1.1) * (0.3 + 0.7 * now.bright[at]!) : 0;
    }
    const colors = palette[dark ? 'dark' : 'light'];
    for (const { program, at } of [stone, light]) {
      gl.useProgram(program);
      for (const [name, color] of Object.entries(colors)) gl.uniform3fv(at(name), rgb(color));
      gl.uniform1f(at('dpr'), dpr);
      gl.uniform2fv(at('state'), states);
    }
    gl.disable(gl.BLEND);
    gl.useProgram(stone.program);
    const { wall, openings, bands } = plan;
    gl.uniform1f(stone.at('high'), height);
    gl.uniform1f(stone.at('night'), dark ? 1 : 0);
    gl.uniform1f(stone.at('rim'), plan.rim);
    gl.uniform1f(stone.at('ajar'), now.ajar);
    gl.uniform1f(stone.at('hangs'), plan.door ? 1 : 0);
    gl.uniform1f(stone.at('seen'), now.seen);
    gl.uniform1fv(stone.at('lift'), now.lifts);
    gl.uniform1fv(stone.at('bright'), now.bright);
    gl.uniform1f(stone.at('ledge'), step);
    gl.uniform1fv(
      stone.at('view'),
      Float32Array.from({ length: MOST }, (_, at) => slots[at] ?? -1),
    );
    gl.uniform1i(stone.at('count'), openings.length);
    gl.uniform1i(stone.at('courses'), Math.min(BANDS, bands.length));
    gl.uniform4f(stone.at('wall'), wall.left, wall.right, wall.top, wall.bottom);
    gl.uniform4fv(
      stone.at('box'),
      pad(
        openings.flatMap(({ x, bottom, width, height }) => [x, bottom, width, height]),
        MOST * 4,
      ),
    );
    gl.uniform2fv(stone.at('band'), pad(bands.slice(0, BANDS).flat(), BANDS * 2));
    gl.bindVertexArray(walls);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!count) return;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(light.program);
    gl.uniform2f(light.at('page'), plan.width, plan.height);
    gl.uniform1f(light.at('time'), time);
    gl.uniform1fv(light.at('bright'), now.bright);
    gl.bindVertexArray(lights);
    gl.drawArrays(gl.POINTS, 0, count);
  };

  const tick = (at: number) => {
    frame = 0;
    // On a busy device a frame can be dated before the moment that asked for it. Time never runs back,
    // or the light would leap far beyond white.
    const passed = Math.min(0.05, Math.max(0, (at - last) / 1000));
    last = at;
    const still = calm();
    const ease = still ? 1 : 1 - Math.exp(-passed * 7);
    let moving = false;
    const glide = (value: number, goal: number) => {
      if (Math.abs(goal - value) < 0.002) return goal;
      moving = true;
      return value + (goal - value) * ease;
    };
    for (let index = 0; index < MOST; index++) {
      now.lamps[index] = glide(now.lamps[index]!, to.lamps[index] ?? 0);
      now.bright[index] = glide(now.bright[index]!, to.bright[index] ?? 0);
    }
    now.ajar = glide(now.ajar, to.ajar);
    now.seen = glide(now.seen, 1);
    for (let index = 0; index < MOST; index++)
      now.lifts[index] = glide(now.lifts[index]!, index === lifted ? 1 : 0);
    if (time < falls) {
      time = still ? falls : time + passed;
      moving = true;
    }
    draw();
    if (moving) wake();
  };
  const wake = () => {
    if (frame) return;
    if (performance.now() - last > 100) last = performance.now() - 16;
    frame = requestAnimationFrame(tick);
  };

  return {
    /** Lays out the wall. Lights that were there before stay in place, and new ones grow. */
    build(next: Plan, counts: readonly number[]) {
      plan = next;
      setViews(next.views ?? []);
      const data: number[] = [];
      const before = heaps;
      falls = 0;
      next.openings.forEach((opening, index) => {
        const amount = counts[index] ?? 0;
        const { size, tall, lights } = lightsOf(opening, amount);
        const known = Math.min(before[index] ?? 0, lights.length);
        lights.forEach(({ x, y }, at) => {
          const start =
            at < known
              ? -1
              : 0.12 + index * 0.05 + ((at - known) / Math.max(12, lights.length)) * 0.7;
          falls = Math.max(falls, start + 0.72);
          data.push(x, y, size, at / Math.max(1, lights.length), index, start, tall);
        });
      });
      heaps = next.openings.map((_, index) => counts[index] ?? 0);
      step = stepOf(next.openings, heaps);
      count = data.length / 7;
      time = 0;
      gl.bindVertexArray(lights);
      buffer(new Float32Array(data));
      read(light.program, 'at', 4, 28);
      read(light.program, 'way', 2, 28, 16);
      read(light.program, 'tall', 1, 28, 24);
      if (calm()) time = falls;
      draw();
      wake();
    },
    show(look: Look, isDark: boolean) {
      const changed = dark !== isDark;
      dark = isDark;
      to = look;
      if (changed) draw();
      wake();
    },
    /** Brings what is behind one opening a little closer, for a finger or a mouse that is over it. */
    lift(opening: number) {
      if (opening === lifted) return;
      lifted = opening;
      wake();
    },
    close() {
      cancelAnimationFrame(frame);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
