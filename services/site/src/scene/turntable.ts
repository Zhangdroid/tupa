/*
 * Draws the models of a page while someone turns them. All of them share one graphics context, since a
 * browser allows only a few. Each model stands on the page as a picture. When it is turned, it is
 * traced here and copied into the canvas over its picture. Back home the picture shows again, and
 * nothing is drawn at all.
 */
import { Strain } from '@tupa/controls';
import { icons } from '../../../../packages/shared/design/icons/generated/icons';
import { bind, dataTexture, prepareProgram, type Program } from './gl';
import { HOUSE } from './house';
import { spread, TRACE, VERTEX } from './host-stage';
import { clamp } from './math';
import { NOISE } from './shaders';
import { signField, THINGS } from './things';
import { type Lamps, zoomOf } from './rooms';
import type { Turn } from './turn';
import { type ModelName, VIEWS } from './views';

/** One model on the page, and how far it is turned. */
export interface Seat {
  name: ModelName;
  turn: Turn;
  /** Only the house has lamps, one in each room. */
  lamps?: Lamps;
  canvas: HTMLCanvasElement;
  /** Tells whether the canvas shows the model, or the picture does. */
  onShow: (live: boolean) => void;
  /** Runs before each frame in which it moved. */
  onMove?: (turn: number) => void;
}
interface Sitting extends Seat {
  film?: WebGLFramebuffer;
  picture?: WebGLTexture;
  gathered: number;
  live: boolean;
}
type Kind = 'server' | 'thing' | 'home';
const BODIES: Record<Kind, string> = { server: TRACE, thing: THINGS, home: HOUSE };

/** So many slightly shifted frames give clean edges and soft shadows. */
const FRAMES = 32;
/** On the way home the picture takes over after this many, when no difference is left to see. */
const HOME = 12;
const SIGNS = (['suitcase', 'mail', 'photo', 'receipt'] as const).map((name) => icons[name].solid);
const CELL = 128;
/** The colors as models/render.mjs writes them, with a grain as fine as in a picture that was made smaller. */
const SHOW = `in vec2 at; out vec4 o; uniform sampler2D picture; ${NOISE}
void main(){
  vec4 v=texture(picture,at); if(v.a<.002){ o=vec4(0.); return; } vec3 c=v.rgb/v.a, over=max(c-.62,0.); c=min(c,.62)+.38*(1.-exp(-over/.38)); c=mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));
  float n=hash(floor(gl_FragCoord.xy))+hash(floor(gl_FragCoord.xy)+53.7)-1., l=dot(c,vec3(.3,.6,.1)); c+=n*.018*l*(1.-l); o=vec4(clamp(c,0.,1.)*v.a,v.a);
}`;

class Turntable {
  private readonly gl: WebGL2RenderingContext;
  private readonly strain: Strain;
  private readonly show: ReturnType<typeof prepareProgram>;
  private readonly tracers = new Map<Kind, ReturnType<typeof prepareProgram>>();
  private readonly finished = new Map<Kind | 'show', Program>();
  private readonly moving = new Map<Seat, Sitting>();
  private signs: WebGLTexture | undefined;
  private frame = 0;
  private wait = 0;
  private last = 0;
  private scale = 1;
  private slow = 0;

  constructor() {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { antialias: false, depth: false });
    if (
      !gl?.getExtension('EXT_color_buffer_float') &&
      !gl?.getExtension('EXT_color_buffer_half_float')
    )
      throw new Error('This browser cannot draw the models');
    this.gl = gl;
    this.strain = new Strain(gl);
    this.show = prepareProgram(gl, VERTEX, SHOW);
    gl.bindVertexArray(gl.createVertexArray());
    canvas.addEventListener('webglcontextlost', () => {
      cancelAnimationFrame(this.frame);
      clearTimeout(this.wait);
      for (const one of this.moving.values()) one.onShow(false);
      table = undefined;
    });
  }
  /** Something about this model changed. */
  wake(seat: Seat) {
    if (isHome(seat) && !seat.lamps && !this.moving.has(seat)) return;
    const one = this.moving.get(seat) ?? { ...seat, gathered: 0, live: false };
    one.gathered = 0;
    this.moving.set(seat, one);
    const kind = kindOf(seat);
    if (!this.tracers.has(kind)) {
      this.tracers.set(kind, prepareProgram(this.gl, VERTEX, BODIES[kind]));
      this.gl.flush();
    }
    this.go();
  }
  leave(seat: Seat) {
    const one = this.moving.get(seat);
    if (!one) return;
    this.moving.delete(seat);
    this.gl.deleteTexture(one.picture ?? null);
    this.gl.deleteFramebuffer(one.film ?? null);
    if (one.live) one.onShow(false);
  }
  private go() {
    if (this.frame) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }
  private readonly tick = (now: number) => {
    this.frame = 0;
    const gap = now - this.last;
    this.last = now;
    const dt = clamp(gap / 1000, 0.001, 0.034);
    let again = false;
    let turning = false;
    let waiting = false;
    for (const [seat, one] of this.moving) {
      const tracer = this.tracers.get(kindOf(seat))!;
      // The driver still works on it. Until then the picture stays.
      if (!this.show.ready() || !tracer.ready()) {
        waiting = true;
        continue;
      }
      const lights = one.lamps?.step(dt) ?? false;
      const moves = one.turn.step(dt) || lights;
      if (moves) one.gathered = 0;
      if (one.gathered === 0) one.onMove?.(one.turn.x);
      // Under a finger it moves by itself, and starts again with each move.
      const fresh = one.gathered === 0;
      turning ||= fresh;
      if (one.gathered < FRAMES) this.draw(one, fresh ? this.scale : 1);
      if (isHome(one) && one.gathered >= HOME) this.leave(seat);
      else again ||= moves || one.gathered < FRAMES;
    }
    if (turning) {
      /* A slow phone gets fewer pixels while things move. At rest they are sharp. */
      this.slow = gap > 24 && this.strain.behind ? this.slow + 1 : Math.max(0, this.slow - 1);
      if (this.slow > 5 && this.scale > 0.4) {
        this.scale *= 0.75;
        this.slow = 0;
      }
      this.strain.measure();
    }
    if (again) this.frame = requestAnimationFrame(this.tick);
    else if (waiting) {
      clearTimeout(this.wait);
      this.wait = window.setTimeout(() => this.go(), 30);
    }
  };
  private program(kind: Kind | 'show') {
    let program = this.finished.get(kind);
    if (!program) {
      program = (kind === 'show' ? this.show : this.tracers.get(kind)!).finish();
      this.finished.set(kind, program);
    }
    return program;
  }
  private draw(one: Sitting, scale: number) {
    const { gl } = this;
    const view = VIEWS[one.name];
    const { clientWidth, clientHeight } = one.canvas;
    const dpr = Math.min(devicePixelRatio || 1, 2) * scale;
    const w = Math.round(Math.min(clientWidth, clientHeight * view.aspect) * dpr);
    const h = Math.round(w / view.aspect);
    if (!w || !h) return;
    if (one.canvas.width !== w || one.canvas.height !== h || !one.picture) {
      one.canvas.width = w;
      one.canvas.height = h;
      gl.deleteTexture(one.picture ?? null);
      one.picture = dataTexture(gl, w, h, null, true);
      one.film ??= gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, one.film);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, one.picture, 0);
      one.gathered = 0;
    }
    const board = gl.canvas as HTMLCanvasElement;
    if (board.width < w) board.width = w;
    if (board.height < h) board.height = h;
    gl.viewport(0, 0, w, h);
    const p = this.program(kindOf(one));
    const [x, y] = spread(one.gathered);
    const [lx, ly] = spread(one.gathered + 7);
    gl.bindFramebuffer(gl.FRAMEBUFFER, one.film!);
    p.use();
    if (one.lamps) {
      gl.uniform1f(p.at('zoom'), zoomOf({ turn: one.turn.x, zoom: VIEWS.home.zoom }));
      gl.uniform1fv(p.at('lamps'), one.lamps.now);
      gl.uniform3f(p.at('lamp'), -0.62 + lx * 0.4, 1.05, 0.72 + ly * 0.4);
    } else if ('zoom' in view) {
      gl.uniform1i(p.at('model'), view.shape);
      gl.uniform1i(p.at('part'), 0);
      // Its corners come nearer while it turns. The one that fills its picture steps back for them.
      const back = one.name === 'cabinet' ? 0.13 * Math.sin(one.turn.x) ** 2 : 0;
      gl.uniform1f(p.at('zoom'), view.zoom * (1 - back));
      gl.uniform1f(p.at('go'), 1);
      gl.uniform1f(p.at('swing'), 0);
      gl.uniform1f(p.at('lift'), 0);
      gl.uniform3f(p.at('lamp'), -0.62 + lx * 0.4, 1.05, 0.72 + ly * 0.4);
      bind(gl, p, { signs: (this.signs ??= this.carve()) });
    } else {
      gl.uniform1i(p.at('from'), view.shape);
      gl.uniform1i(p.at('to'), view.shape);
      gl.uniform1f(p.at('f'), 1);
      gl.uniform3f(p.at('lamp'), -0.62 + lx * 0.34, 1.05, 0.62 + ly * 0.34);
    }
    gl.uniform1f(p.at('aspect'), view.aspect);
    gl.uniform2f(p.at('size'), w, h);
    gl.uniform2f(p.at('turn'), one.turn.x, view.up);
    gl.uniform2f(p.at('shift'), one.gathered ? x * 1.3 : 0, one.gathered ? y * 1.3 : 0);
    /* Each new frame counts for its share of the average. */
    gl.enable(gl.BLEND);
    gl.blendColor(0, 0, 0, 1 / (one.gathered + 1));
    gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.BLEND);
    one.gathered++;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const show = this.program('show');
    show.use();
    bind(gl, show, { picture: one.picture });
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    const page = one.canvas.getContext('2d')!;
    page.globalCompositeOperation = 'copy';
    page.drawImage(board, 0, board.height - h, w, h, 0, 0, w, h);
    if (!one.live) {
      one.live = true;
      one.onShow(true);
    }
  }
  /** The signs on the doors of the cabinet. */
  private carve() {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    const width = CELL * SIGNS.length;
    // Half floats, because a phone may not blend between whole ones.
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R16F,
      width,
      CELL,
      0,
      gl.RED,
      gl.FLOAT,
      signField(SIGNS, CELL),
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }
}
const kindOf = ({ name }: Seat): Kind =>
  name === 'home' ? 'home' : 'zoom' in VIEWS[name] ? 'thing' : 'server';
const isHome = ({ turn, lamps }: Seat) => turn.isHome && (lamps?.isHome ?? true);

let table: Turntable | undefined;
let broken = false;
/** The table of this page, or nothing on a computer that cannot draw it. The pictures stay then. */
export const turntable = () => {
  if (broken) return;
  try {
    return (table ??= new Turntable());
  } catch {
    broken = true;
    return;
  }
};
