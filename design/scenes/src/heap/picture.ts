import { clamp, lerp } from '../geometry';
import { palette } from '../palettes';
import { type ArchPlan, buildHeap, densityOf, STRIDE } from './shape';

const VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec4 P; layout(location=1) in vec4 L; layout(location=2) in float rank;
uniform vec2 page; uniform vec3 pointer; uniform float eye, middle, dpr, stride, built, ground, top, sun, night, level, real, flow, lit, closed;
uniform highp float base;
uniform vec3 deep, mid, pale, ember, glow;
out vec4 color; out float width;
vec3 shade(float tone, float warm) {
  vec3 cool = tone<.5 ? mix(deep,mid,smoothstep(0.,.5,tone)) : mix(mid,pale,(tone-.5)*2.);
  return mix(mix(cool,ember,smoothstep(.04,.42,warm)), glow, smoothstep(.45,.92,warm));
}
void main() {
  vec3 p = P.xyz, rand = fract(vec3(P.w*91.7, P.w*517.3, P.w*1733.1));
  float tone = L.x+L.z*sun*.2-night*.05, size = L.y, warm = L.w*lit;
  if (rank >= 0.) {
    float f = flow>.00005 ? smoothstep(rank-flow, rank+flow*.02, level) : step(rank, level);
    if (base>.5 && f<1.) f = 0.;
    if (f <= 0.) {
      float away = rank-level;
      warm = (.34*exp(-away*22.)+.12*exp(-away*4.)*min(1.,level*30.))*lit;
      tone = .05+.06*rand.y;
    } else {
      // A new grain falls from the top of the arch onto the heap.
      float fall = 1.-f*f;
      p.x = mix(p.x, middle+(rand.x-.5)*46., fall*fall);
      p.y = mix(p.y, top+6.+34.*rand.z, fall);
      float below = clamp((level-rank)*9., 0., 1.);
      warm = mix(.74+.2*rand.y, .42+.26*rand.y, below);
      // What is only tried out is paler than what is really there.
      if (rank > real) warm = .8+.18*rand.y;
      warm = min(1., warm+step(.985,rand.z)*.15)*lit;
      tone = mix(.5+.25*rand.y, tone, lit);
      size *= 1.12;
    }
    if (base>.5) { tone = mix(.4, .06, f<=0. ? 1. : lit); if (f<=0.) warm *= .8; }
  }
  // The arch grows from the ground.
  float order = clamp((ground-P.y)/(ground-top), 0., 1.);
  float g = clamp(built*1.9-order*.75-rand.x*.15, 0., 1.); g = 1.-pow(1.-g,3.);
  p.y = mix(ground-rand.y*16.*g, p.y, g); p.x += (rand.z-.5)*90.*(1.-g)*(1.-g);
  if (pointer.z > 0.) {
    vec2 d = p.xy-pointer.xy; float near = exp(-dot(d,d)/1700.)*pointer.z;
    p.xy += normalize(d+.001)*near*19.*(.25+rand.x*rand.x)*(1.-base);
    // No grain lies below the ground.
    p.y = min(p.y, max(P.y, ground));
  }
  // What lies deeper moves less. Everything meets on the ground.
  float s = 1400./(1400.-p.z); vec2 from = vec2(eye,ground), at = from+(p.xy-from)*s;
  gl_Position = vec4(at/page*vec2(2.,-2.)+vec2(-1.,1.), .5-p.z*.002+base*.012, 1.);
  float noise = base>.5 ? 0. : (rand.y-.5)*mix(.16,.08,smoothstep(.1,.6,warm));
  float glint = base>.5 ? 0. : step(.975,rand.y)*(1.-warm)*.22*smoothstep(.12,.5,tone);
  // A base under the grains closes the surface. The loose rim has none.
  float w = (base>.5 ? (L.y<.77?0.:closed) : (.96+.56*rand.x*rand.x)*sqrt(stride))*size*dpr*step(.02,g)*s;
  color = vec4(shade(clamp(tone+glint,0.,1.),clamp(warm,0.,1.))*(1.+noise), min(1.,w*w));
  gl_PointSize = width = max(1.,w);
  if (w<.05) gl_Position = vec4(2.,2.,2.,1.);
}`;
const FRAGMENT = `#version 300 es
precision mediump float;
in vec4 color; in float width; uniform highp float base; out vec4 o;
void main() {
  float a = color.a*clamp((.5-length(gl_PointCoord-.5))*width+.5,0.,1.);
  if (a<mix(.04,.5,base)) discard;
  a = max(a,base);
  o = vec4(color.rgb*a,a);
}`;

/** The base needs larger grains where there are fewer. */
const closedBy = (plan: ArchPlan) => 5.3 / Math.sqrt(densityOf(plan));

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/** From the finest picture to the fastest. Fewer grains look coarse, so that comes last. */
const qualities = [
  { sharpness: 3, stride: 1 },
  { sharpness: 2, stride: 1 },
  { sharpness: 1.5, stride: 1 },
  { sharpness: 1.5, stride: 2 },
  { sharpness: 1, stride: 2 },
];
/** Kept for the next visit: a device that was slow once does not have to prove it again. */
let pace = 0;

/**
 * Draws a stone arch with a heap of light in it, see `Heap`. It draws only while something changes
 * and in sight, and with a coarser picture where frames are slow. Throws without WebGL2.
 */
export class HeapPicture {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly uniforms = new Map<string, WebGLUniformLocation | null>();
  private readonly pointer = { x: 0, y: 0, near: 0, toX: 0, toY: 0, toNear: 0 };
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly watchers: { disconnect(): void }[] = [];
  private readonly returned = () => {
    this.wake();
  };
  private worker: Worker | undefined;
  private plan: ArchPlan | undefined;
  private turn = 0;
  private count = 0;
  private built = 0;
  private level = { now: 0, to: 0 };
  private real = { now: 0, to: 0 };
  private lit = { now: 0, to: 0 };
  private flow = 0;
  private last = 0;
  private slow = 0;
  private moved = false;
  private request = 0;
  private visible = true;
  private disposed = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly isDark: () => boolean,
    /** Receives how many grains fit into the arch. */
    private readonly onGrains: (count: number) => void,
  ) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: true });
    if (!gl) throw Error('webgl2_unavailable');
    this.gl = gl;
    this.program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, FRAGMENT],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw Error(gl.getShaderInfoLog(shader) || 'shader_failed');
      gl.attachShader(this.program, shader);
    }
    gl.linkProgram(this.program);
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS))
      throw Error(gl.getProgramInfoLog(this.program) || 'shader_failed');
    gl.bindVertexArray(gl.createVertexArray());
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    for (let i = 0; i < 3; i++) gl.enableVertexAttribArray(i);
    const sight = new IntersectionObserver(([entry]) => {
      this.visible = entry!.isIntersecting;
      this.returned();
    });
    sight.observe(canvas);
    const theme = new MutationObserver(() => this.wake());
    theme.observe(document.documentElement, { attributes: true });
    this.watchers.push(sight, theme);
    document.addEventListener('visibilitychange', this.returned);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', this.wake);
  }

  /** Places the grains for a new size. The old picture stays until the new one is ready. */
  layout(plan: ArchPlan) {
    const turn = ++this.turn;
    const show = ({ grains, inside }: ReturnType<typeof buildHeap>) => {
      if (this.disposed || turn !== this.turn) return;
      this.plan = plan;
      this.count = grains.length / STRIDE;
      this.gl.bufferData(this.gl.ARRAY_BUFFER, grains, this.gl.STATIC_DRAW);
      this.onGrains(inside);
      this.wake();
    };
    const worker = (this.worker ??= new Worker(new URL('./worker.ts', import.meta.url), {
      type: 'module',
    }));
    worker.onmessage = ({ data }: MessageEvent<ReturnType<typeof buildHeap> & { turn: number }>) =>
      data.turn === turn && show(data);
    worker.onerror = (event) => {
      event.preventDefault();
      show(buildHeap(plan));
    };
    worker.postMessage({ plan, turn });
  }

  /** From 0 to 1: what is really there, what the heap shows, and whether its light is on. */
  set(real: number, level: number, lit: boolean) {
    [this.real.to, this.level.to, this.lit.to] = [real, level, lit ? 1 : 0];
    this.wake();
  }

  /** Grains near this point of the window move aside. Without a point they return. */
  part(at?: { x: number; y: number }) {
    if (this.calm.matches) return;
    const { pointer } = this;
    if (!at) pointer.toNear = 0;
    else {
      const { left, top, width, height } = this.canvas.getBoundingClientRect();
      const [x, y] = [at.x - left, at.y - top];
      const over = x > -60 && y > -60 && x < width + 60 && y < height + 60;
      if (!over && !pointer.toNear) return;
      pointer.toNear = over ? 1 : 0;
      [pointer.toX, pointer.toY] = [x, y];
      if (pointer.near < 0.02) [pointer.x, pointer.y] = [x, y];
    }
    this.wake();
  }

  readonly wake = () => {
    if (this.request || this.disposed) return;
    this.last = performance.now();
    this.request = requestAnimationFrame(this.tick);
  };

  private readonly tick = (now: number) => {
    this.request = 0;
    if (!this.visible || document.hidden || !this.plan) return;
    const elapsed = now - this.last;
    const dt = clamp(elapsed / 1000, 0.001, 0.1);
    this.last = now;
    const still = this.calm.matches;
    const share = (speed: number) => (still ? 1 : 1 - Math.exp(-dt * speed));
    this.keepPace(elapsed);
    if (this.built < 1) this.built = still ? 1 : Math.min(1, this.built + dt / 1.5);
    let moving = this.built < 1;
    const glide = (value: { now: number; to: number }, speed: number, close: number) => {
      if (Math.abs(value.to - value.now) <= close) value.now = value.to;
      else {
        value.now += (value.to - value.now) * share(speed);
        moving = true;
      }
    };
    // The heap comes once most of the arch stands.
    if (this.built > 0.55) {
      const before = this.level.now;
      glide(this.level, 3.4, 0.00002);
      glide(this.real, 3.4, 0.00002);
      glide(this.lit, 5, 0.002);
      // The faster the heap grows, the more grains are in the air.
      const speed = still ? 0 : Math.max(0, (this.level.now - before) / dt);
      this.flow += (Math.min(0.3, speed * 0.42) - this.flow) * share(9);
      if (this.flow < 0.00005) this.flow = 0;
      else moving = true;
    }
    const { pointer } = this;
    const pull = share(9);
    const [dx, dy, dn] = [
      pointer.toX - pointer.x,
      pointer.toY - pointer.y,
      pointer.toNear - pointer.near,
    ];
    if (Math.abs(dn) > 0.002 || (pointer.toNear && Math.hypot(dx, dy) > 0.3)) {
      pointer.x += dx * pull;
      pointer.y += dy * pull;
      pointer.near += dn * pull;
      moving = true;
    } else pointer.near = pointer.toNear;
    this.draw(this.plan);
    this.moved = moving;
    if (moving) this.request = requestAnimationFrame(this.tick);
  };

  /** Everything here moves for a second or two, so the picture gives way after a few slow frames. */
  private keepPace(elapsed: number) {
    // The first frame after a rest says nothing about the device.
    if (elapsed > 1000 || !this.moved) this.slow = 0;
    else this.slow = elapsed > 27 ? this.slow + (elapsed > 60 ? 2 : 1) : Math.max(0, this.slow - 2);
    this.moved = true;
    if (this.slow < 8 || pace === qualities.length - 1) return;
    pace++;
    this.slow = 0;
  }

  private at(name: string) {
    let location = this.uniforms.get(name);
    if (location === undefined) {
      location = this.gl.getUniformLocation(this.program, name);
      this.uniforms.set(name, location);
    }
    return location;
  }

  private draw(plan: ArchPlan) {
    const { gl, canvas, pointer } = this;
    const { sharpness, stride } = qualities[pace]!;
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    // A plain screen shows two drawn pixels as one, or fine grain would turn into coarse dots.
    const dpr = Math.min(Math.max(devicePixelRatio || 1, 2), sharpness);
    const [across, down] = [Math.round(w * dpr), Math.round(h * dpr)];
    if (!across || !down) return;
    if (canvas.width !== across || canvas.height !== down)
      [canvas.width, canvas.height] = [across, down];
    gl.viewport(0, 0, across, down);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.program);
    const dark = this.isDark();
    const now = new Date();
    const values = {
      dpr,
      stride,
      built: this.built,
      ground: plan.y + plan.height,
      top: plan.y,
      middle: plan.x + plan.width / 2,
      eye: w / 2 + (lerp(0.5, pointer.x / w, pointer.near) - 0.5) * w * 1.7,
      // The side in the sun changes from morning to evening.
      sun: clamp((12.5 - now.getHours() - now.getMinutes() / 60) / 6, -1, 1),
      night: dark ? 1 : 0,
      level: this.level.now,
      real: this.real.now,
      lit: this.lit.now,
      flow: this.flow,
      closed: closedBy(plan),
    };
    for (const [name, value] of Object.entries(values)) gl.uniform1f(this.at(name), value);
    gl.uniform2f(this.at('page'), w, h);
    gl.uniform3f(this.at('pointer'), pointer.x, pointer.y, pointer.near);
    for (const [name, hex] of Object.entries(palette[dark ? 'dark' : 'light']))
      gl.uniform3fv(this.at(name), rgb(hex));
    for (const [base, every] of [
      [1, 3],
      [0, stride],
    ] as const) {
      gl.uniform1f(this.at('base'), base);
      const step = STRIDE * 4 * every;
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, step, 0);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, step, 16);
      gl.vertexAttribPointer(2, 1, gl.FLOAT, false, step, 32);
      gl.drawArrays(gl.POINTS, 0, Math.floor(this.count / every));
    }
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.request);
    document.removeEventListener('visibilitychange', this.returned);
    matchMedia('(prefers-color-scheme: dark)').removeEventListener('change', this.wake);
    for (const watcher of this.watchers.splice(0)) watcher.disconnect();
    this.worker?.terminate();
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
