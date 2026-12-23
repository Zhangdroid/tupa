/*
 * The grains that carry something from one picture to the next. Each grain is a small part of the
 * first picture and becomes a part of the second one. Where they are depends only on `t`, so they go
 * back the same way, and nothing is drawn while nobody scrolls.
 */
import { createProgram } from './gl';
import { clamp } from './math';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** A part of a picture, from 0 to 1. */
export interface Part extends Box {
  of: HTMLImageElement;
}

const VERTEX = `uniform sampler2D first, second; uniform vec4 fromBox, toBox, fromPart, toPart; uniform vec2 size, grain; uniform float t, high, dots, corner; out vec4 tone;
float hash(float n){ return fract(sin(n*12.9898)*43758.5453); }
void main(){
  float id=float(gl_VertexID), r=hash(id+.5), q=hash(id+91.7), s=hash(id+17.3);
  vec2 at=fract(vec2(.5)+id*vec2(.7548776662,.5698402910));
  /* The side that is nearer to the goal leaves first. */
  float wait=mix(toBox.x>fromBox.x?1.-at.x:at.x,r,.55), e=clamp(t*1.85-wait*.85,0.,1.); e=e*e*e*(e*(e*6.-15.)+10.);
  /* No grain comes to lie outside the round corners. */
  vec2 edge=max(corner-min(at,1.-at)*toBox.zw,0.); if(length(edge)>corner){ gl_PointSize=0.; gl_Position=vec4(2.); return; }
  vec4 a=textureLod(first,fromPart.xy+at*fromPart.zw,0.), b=textureLod(second,toPart.xy+at*toPart.zw,0.);
  vec2 from=fromBox.xy+at*fromBox.zw, to=toBox.xy+at*toBox.zw, way=to-from; float air=sin(3.14159265*e), far=length(way);
  vec2 p=mix(from,to,e);
  p.y-=air*far*high*(.35+q);
  p+=air*far*.05*vec2(sin(e*7.+s*6.283),cos(e*6.+q*6.283))*(.4+r);
  /* On the way some of them carry the light of the lamps. */
  vec3 lamp=mix(vec3(.98,.63,.22),vec3(1.,.84,.52),s), stone=mix(vec3(.13,.29,.25),vec3(.27,.45,.39),q);
  vec3 c=mix(a.rgb,b.rgb/max(b.a,.01),smoothstep(.45,.95,e)); c=mix(c,r<.42?lamp:stone,smoothstep(0.,.55,air)*.85);
  float shown=smoothstep(.0,.04,e)*smoothstep(.18,.5,mix(1.,b.a,smoothstep(.5,1.,e)));
  gl_PointSize=mix(mix(grain.x,grain.y,e),dots*(.7+1.5*s*s),smoothstep(0.,.5,air))*step(.01,shown);
  tone=vec4(c,1.)*shown; gl_Position=vec4(p/size*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
}`;
const FRAGMENT = `in vec4 tone; out vec4 o; void main(){ float d=length(gl_PointCoord-.5); float a=smoothstep(.5,.36,d); if(a<.02) discard; o=tone*a; }`;

export class Pour {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: ReturnType<typeof createProgram>;
  private readonly textures = new Map<HTMLImageElement, WebGLTexture>();
  private isEmpty = true;
  private lost = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly count: number,
  ) {
    const gl = canvas.getContext('webgl2', { antialias: false, depth: false, alpha: true });
    if (!gl) throw new Error('This browser cannot draw the grains');
    this.gl = gl;
    this.program = createProgram(gl, VERTEX, FRAGMENT);
    gl.bindVertexArray(gl.createVertexArray());
    canvas.addEventListener('webglcontextlost', () => (this.lost = true));
  }
  private texture(image: HTMLImageElement) {
    let texture = this.textures.get(image);
    if (texture) return texture;
    const { gl } = this;
    texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.textures.set(image, texture);
    return texture;
  }
  /** Takes the pictures over before they are needed, so that no frame waits for them. */
  learn(images: HTMLImageElement[]) {
    if (!this.lost) for (const image of images) this.texture(image);
  }
  clear() {
    if (this.isEmpty || this.lost) return;
    this.isEmpty = true;
    this.gl.clearColor(0, 0, 0, 0);
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);
  }
  /** `high` is how far they rise on the way, as a part of it. The second picture has round corners. */
  draw(t: number, from: Box, first: Part, to: Box, second: Part, high: number, corner = 0) {
    const { gl, canvas, program: p, count } = this;
    if (this.lost) return;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const [wide, tall] = [Math.round(w * dpr), Math.round(h * dpr)];
    if (canvas.width !== wide || canvas.height !== tall) {
      canvas.width = wide;
      canvas.height = tall;
    }
    this.isEmpty = false;
    gl.viewport(0, 0, wide, tall);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    p.use();
    const box = (name: string, { x, y, w: width, h: height }: Box) =>
      gl.uniform4f(p.at(name), x, y, width, height);
    box('fromBox', from);
    box('toBox', to);
    box('fromPart', first);
    box('toPart', second);
    [first, second].forEach(({ of }, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, this.texture(of));
      gl.uniform1i(p.at(i ? 'second' : 'first'), i);
    });
    /* So large that they close the picture where they lie still. */
    const grain = ({ w: width, h: height }: Box) =>
      Math.max(1.2, Math.sqrt((width * height) / count) * 1.7) * dpr;
    gl.uniform2f(p.at('grain'), grain(from), grain(to));
    gl.uniform1f(p.at('dots'), clamp(w / 520, 1.5, 2.4) * dpr);
    gl.uniform2f(p.at('size'), w, h);
    gl.uniform1f(p.at('t'), t);
    gl.uniform1f(p.at('high'), high);
    gl.uniform1f(p.at('corner'), corner);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.POINTS, 0, count);
  }
  dispose() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
