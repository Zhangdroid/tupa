import type { Cloud } from './cloud';
import type { SceneName } from './names';
import { clamp, lerp, step } from './geometry';
import type { Palette } from './palettes';
import { COLUMNS as FIELD_COLUMNS, type Field, ROWS as FIELD_ROWS } from './field';

interface Camera {
  yaw: number;
  pitch: number;
  distance: number;
  lift: number;
  zoom: number;
}
const cameras: Record<SceneName, Camera> = {
  arch: { yaw: -0.2, pitch: 0.03, distance: 4.3, lift: -0.12, zoom: 1 },
  tower: { yaw: 0.56, pitch: 0.2, distance: 4.5, lift: -0.14, zoom: 1.02 },
  bridge: { yaw: -0.38, pitch: 0.17, distance: 4.4, lift: -0.06, zoom: 0.92 },
  mountain: { yaw: 0.16, pitch: 0.15, distance: 4.4, lift: -0.12, zoom: 0.96 },
  coast: { yaw: 0.2, pitch: 0.13, distance: 4.4, lift: -0.05, zoom: 0.98 },
  city: { yaw: -0.14, pitch: 0.2, distance: 4.4, lift: -0.26, zoom: 1 },
};

/** A part of the page, in CSS pixels. */
export interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface View {
  from: SceneName;
  to: SceneName;
  /** 0 shows `from`, 1 shows `to`. */
  morph: number;
  /** 0 is scattered in space, 1 is gathered. */
  gathered: number;
  /** Extra turn around the vertical axis, in radians. */
  angle: number;
  /** Seconds. Stop the clock to stop all movement. */
  time: number;
  palette: Palette;
  /** The most drawn pixels for each CSS pixel. */
  sharpness?: number;
  /** Draw every nth grain, larger. For slow devices and small sizes. */
  stride?: number;
  place?: Place;
  /** Holds text, so grains stay out of it. */
  quiet?: Place | undefined;
  /** The height of the ground, from the top of the canvas. No grain lies below it. */
  floor?: number | undefined;
  /** Moves grains aside, for example around the pointer. */
  field?: Field | undefined;
}

/** The one grain size. The owner likes it as fine as it goes. The base below keeps surfaces closed. */
export const GRAIN = 1.15;

const COLUMNS = 1024;

const VERTEX = `#version 300 es
precision highp float; precision highp sampler2D;
uniform vec4 view; uniform vec3 frame;
uniform float morph, time, gathered, wide, dpr, base, grain;
uniform vec3 deep, mid, pale, ember, glow;
uniform sampler2D posA, posB, lookA, lookB;
uniform int cols, stride;
uniform sampler2D field; uniform float parting;
uniform vec4 place; uniform vec2 page; uniform vec4 quiet; uniform float spill, ground;
out vec4 color; out float width;
vec3 flow(vec3 q) {
  return vec3(sin(q.y*2.7+q.z*1.9+time*.35), sin(q.z*2.3+q.x*3.1-time*.28), sin(q.x*2.9+q.y*2.1+time*.31));
}
vec3 seen(vec3 p) {
  float c = cos(view.x), s = sin(view.x);
  p = vec3(c*p.x+s*p.z, p.y-view.w, -s*p.x+c*p.z);
  c = cos(view.y); s = sin(view.y);
  p = vec3(p.x, c*p.y-s*p.z, s*p.y+c*p.z);
  p.z -= view.z;
  return p;
}
vec4 project(vec3 p) {
  float n = .04, r = 14.;
  return vec4(p.x*frame.x, p.y*frame.y-frame.z*p.z, (-(r+n)*p.z-2.*r*n)/(r-n), -p.z);
}
float eased(float x) { x = clamp(x,0.,1.); return x*x*x*(x*(x*6.-15.)+10.); }
vec3 shade(float tone, float warm) {
  vec3 cool = tone<.5 ? mix(deep,mid,smoothstep(0.,.5,tone)) : mix(mid,pale,(tone-.5)*2.);
  return mix(mix(cool,ember,smoothstep(.04,.42,warm)), glow, smoothstep(.45,.92,warm));
}
void main() {
  int id = gl_VertexID*stride;
  ivec2 at = ivec2(id%cols, id/cols);
  vec4 a = texelFetch(posA,at,0), b = texelFetch(posB,at,0);
  vec4 la = texelFetch(lookA,at,0), lb = texelFetch(lookB,at,0);
  float r = a.w;
  vec3 rand = fract(vec3(r*91.7, r*517.3, r*1733.1));
  float order = .5+.24*a.x-.2*a.y+.16*(rand.x-.5);
  float t = eased(morph*2.1-1.1*clamp(order,0.,1.)), m = 4.*t*(1.-t);
  vec3 p = mix(a.xyz,b.xyz,t), n = flow(p*1.15+rand*.3);
  p += n*m*(.2+.2*rand.y)+(rand-.5)*m*.3;
  float g = eased(gathered*1.8-.8*rand.z);
  p = mix(normalize(rand-.5+.001)*(1.5+rand.x*2.)+n*.5, p, g);
  vec4 look = t>.2+.6*rand.z ? lb : la;
  p += n*(.0015+.006*(1.-look.w));
  // In a larger canvas the edge crumbles, and its grains drift out over the page.
  float reach = length(vec3(p.x,p.y*.6,max(0.,p.z)*.8)), rim = spill*smoothstep(.95,1.5,reach);
  float dust = spill*step(.95,rand.z)*step(.78,reach), far = rand.x*rand.x*mix(.2+.8*rand.y,rand.x,dust);
  // A beam of light stays straight.
  float beam = step(.3,look.y)*step(look.w,.01), gone = max(dust, step(rand.y, rim*.92))*(1.-beam);
  vec3 away = normalize(vec3(p.x*1.1,p.y*.9,-.25)+(rand.yzx-.5)*vec3(1.1,1.1,.5));
  p += gone*(away*far*(dust>.5?2.6:1.5)+n*(.02+.1*far));
  vec3 e = seen(p);
  float still = (1.-smoothstep(0.,.22,m))*smoothstep(.93,1.,g);
  // A soft, slightly recessed base under solid surfaces hides the page between grains.
  if (base>.5) e.z -= .022;
  gl_Position = project(e);
  gl_Position.xy = gl_Position.xy*place.zw+place.xy*gl_Position.w;
  float pushed = 0., hush = 0.;
  // Text stays readable: grains thin out towards the quiet part of the page.
  if (quiet.z>0.) {
    vec2 px = (gl_Position.xy/gl_Position.w*vec2(.5,-.5)+.5)*page;
    vec2 apart = max(max(quiet.xy-px, px-quiet.xy-quiet.zw), 0.);
    hush = step(length(apart)/150., rand.y*.9+.1);
  }
  // One lookup for each grain, however long the pointer has been moving.
  if (parting>0.) {
    vec2 shift = textureLod(field, gl_Position.xy/gl_Position.w*vec2(.5,-.5)+.5, 0.).xy;
    float far = length(shift), turn = rand.z*6.283;
    pushed = min(1., far/parting);
    shift = shift*(.3+1.2*rand.x*rand.x)+vec2(cos(turn),sin(turn))*far*.45*rand.y;
    gl_Position.xy += shift/page*vec2(2.,-2.)*gl_Position.w;
  }
  // The picture stands on the ground, so its lowest grains end there.
  float low = (.5-.5*gl_Position.y/gl_Position.w)*page.y;
  hush = max(hush, step(ground, low+rand.x*rand.x*9.));
  float spark = step(.975,rand.y)*(1.-look.y);
  vec3 c = shade(clamp(look.x+spark*.22,0.,1.), look.y);
  float noise = base>.5 ? 0. : (rand.y-.5)*mix(.13,.08,smoothstep(.1,.6,look.y));
  float near = 4.4/max(.3,-e.z), size;
  if (base>.5) size = 2.6*look.w*still*(1.-gone)*(1.-rim)*(1.-smoothstep(.15,.8,pushed))*(1.-hush);
  else size = max(.5,look.z)*(.72+.42*rand.x*rand.x)*grain*mix(1.,.86+.5*step(.93,rand.z),m)*g*mix(1.,.4+.35*rand.y*rand.y,gone*min(1.,far*4.))*mix(1.,.5,rim)*(1.-.2*pushed)*(1.-hush);
  size *= wide*dpr*near*sqrt(float(stride)/(base>.5?3.:1.));
  color = vec4(c*(1.+noise), min(1.,size*size));
  gl_PointSize = width = max(1.,size);
  if (-e.z<.08||size<.05) gl_Position = vec4(2.,2.,2.,1.);
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
in vec4 color; in float width; uniform float solid; out vec4 o;
void main() {
  // Smooth edges, and a grain smaller than a pixel fades instead of staying a hard dot.
  float a = color.a*clamp((.5-length(gl_PointCoord-.5))*width+.5,0.,1.);
  if (a<mix(.04,.5,solid)) discard;
  // The base has no soft edge, or the page would shine through between two grains.
  a = max(a,solid);
  o = vec4(color.rgb*a,a);
}`;

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/** Draws one scene, or a point between two, as grains of light. Throws without WebGL2. */
export class SceneRenderer {
  readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly parallel: KHR_parallel_shader_compile | null;
  private readonly shaders: WebGLShader[] = [];
  private compiled: 'waits' | 'done' | 'failed' = 'waits';
  private readonly field: WebGLTexture;
  private readonly uniforms = new Map<string, WebGLUniformLocation | null>();
  private readonly clouds = new Map<
    SceneName,
    { position: WebGLTexture; look: WebGLTexture; count: number }
  >();

  constructor(private readonly canvas: HTMLCanvasElement) {
    // Grains are round by themselves. Smoothing them again would cost most of the time of a frame.
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: true });
    if (!gl) throw Error('webgl2_unavailable');
    this.gl = gl;
    this.parallel = gl.getExtension('KHR_parallel_shader_compile');
    this.program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, FRAGMENT],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(this.program, shader);
      this.shaders.push(shader);
    }
    gl.linkProgram(this.program);
    gl.bindVertexArray(gl.createVertexArray());
    this.field = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.field);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG16F, FIELD_COLUMNS, FIELD_ROWS);
    for (const [name, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ] as const)
      gl.texParameteri(gl.TEXTURE_2D, name, value);
  }

  /**
   * Whether the driver is done with the program. A new phone takes a while, and any other question
   * would make the page wait for it.
   */
  state() {
    const { gl, program, parallel } = this;
    if (this.compiled !== 'waits') return this.compiled;
    if (parallel && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR))
      return gl.isContextLost() ? 'failed' : 'waits';
    const isFine = gl.getProgramParameter(program, gl.LINK_STATUS);
    if (!isFine) console.warn(this.shaders.map((shader) => gl.getShaderInfoLog(shader)).join(''));
    return (this.compiled = isFine ? 'done' : 'failed');
  }

  private at(name: string) {
    let location = this.uniforms.get(name);
    if (location === undefined) {
      location = this.gl.getUniformLocation(this.program, name);
      this.uniforms.set(name, location);
    }
    return location;
  }

  private texture(data: Float32Array, format: number) {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    const rows = data.length / 4 / COLUMNS;
    gl.texImage2D(gl.TEXTURE_2D, 0, format, COLUMNS, rows, 0, gl.RGBA, gl.FLOAT, data);
    for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, filter, gl.NEAREST);
    return texture;
  }

  /** The count must be a multiple of 1024, and the same for every scene. */
  add({ name, position, look }: Cloud) {
    if (this.clouds.has(name)) return;
    this.clouds.set(name, {
      position: this.texture(position, this.gl.RGBA32F),
      look: this.texture(look, this.gl.RGBA16F),
      count: position.length / 4,
    });
  }

  has(name: SceneName) {
    return this.clouds.has(name);
  }

  /** Returns false while a scene is still missing. */
  draw({
    from,
    to,
    morph,
    gathered,
    angle,
    time,
    palette,
    stride = 1,
    sharpness = 3,
    place,
    quiet,
    floor = 1e6,
    field,
  }: View) {
    const { gl, canvas } = this;
    const [a, b] = [this.clouds.get(from), this.clouds.get(to)];
    if (!a || !b) return false;
    // A plain screen shows two drawn pixels as one, or fine grain would turn into coarse dots.
    const dpr = Math.min(Math.max(devicePixelRatio || 1, 2), sharpness);
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (!w || !h || place?.width === 0 || place?.height === 0) return false;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const f = from === to ? 0 : clamp(morph);
    const eased = step(0, 1, f);
    const mixed = (key: keyof Camera) => lerp(cameras[from][key], cameras[to][key], eased);
    const yaw = mixed('yaw') + angle + 0.45 * Math.sin(f * Math.PI);
    const page = { width: canvas.clientWidth, height: canvas.clientHeight };
    const box = place ?? { x: 0, y: 0, ...page };
    // Fit the scene into the shorter side.
    const aspect = box.width / box.height;
    const fit = aspect < 1.08 ? 1 : 1.08 / aspect;
    const fx = 2.8 * mixed('zoom') * Math.min(1, 0.9 + 0.1 * aspect) * fit;

    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.program);
    gl.uniform4f(this.at('view'), yaw, mixed('pitch'), mixed('distance'), mixed('lift'));
    gl.uniform3f(this.at('frame'), fx, fx * aspect, 0);
    const scale = (box.width * fit) / 390;
    gl.uniform2f(this.at('page'), page.width, page.height);
    gl.uniform4f(
      this.at('place'),
      ((box.x + box.width / 2) / page.width) * 2 - 1,
      1 - ((box.y + box.height / 2) / page.height) * 2,
      box.width / page.width,
      box.height / page.height,
    );
    gl.uniform4f(
      this.at('quiet'),
      quiet?.x ?? 0,
      quiet?.y ?? 0,
      quiet?.width ?? 0,
      quiet?.height ?? 0,
    );
    gl.uniform1f(this.at('ground'), floor);
    gl.uniform1f(this.at('spill'), place ? 1 : 0);
    gl.uniform1f(this.at('parting'), field?.busy ? field.reach : 0);
    const values = { morph: f, time, gathered, dpr, grain: GRAIN, wide: clamp(scale, 0.35, 2.2) };
    for (const [name, value] of Object.entries(values)) gl.uniform1f(this.at(name), value);
    for (const [name, hex] of Object.entries(palette)) gl.uniform3fv(this.at(name), rgb(hex));
    const textures = { posA: a.position, posB: b.position, lookA: a.look, lookB: b.look };
    Object.entries(textures).forEach(([name, texture], unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(this.at(name), unit);
    });
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.field);
    if (field?.busy)
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        FIELD_COLUMNS,
        FIELD_ROWS,
        gl.RG,
        gl.FLOAT,
        field.shift,
      );
    gl.uniform1i(this.at('field'), 4);
    gl.uniform1i(this.at('cols'), COLUMNS);
    for (const [base, every] of [
      [1, 3 * stride],
      [0, stride],
    ] as const) {
      gl.uniform1f(this.at('base'), base);
      gl.uniform1f(this.at('solid'), base);
      gl.uniform1i(this.at('stride'), every);
      gl.drawArrays(gl.POINTS, 0, Math.floor(a.count / every));
    }
    return true;
  }

  dispose() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
