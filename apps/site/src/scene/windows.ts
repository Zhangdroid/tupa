/* A wall of arched windows. Each one is an app: lit when it exists, waiting when it does not. */
import { type Scene, type SceneTarget, wake } from '@tupa/controls';
import { bind, createProgram, dataTexture, type Program } from './gl';
import { calm, clamp, step } from './math';
import { NOISE, OUTPUT } from './shaders';

const VERTEX = `out vec2 at; void main(){ at=vec2(gl_VertexID&1,gl_VertexID>>1); gl_Position=vec4(at*2.-1.,0.,1.); }`;
const FRAGMENT = `in vec2 at; out vec4 o; uniform vec2 size, cells, hand; uniform vec4 grid; uniform float corner, power, dpr; uniform sampler2D lights;
${NOISE}${OUTPUT}
const vec3 GOLD=vec3(1.,.40,.10), CREAM=vec3(1.,.80,.50), STONE=vec3(.034,.070,.063), SAND=vec3(.082,.066,.050), NIGHT=vec3(.0036,.0102,.0092);
float arch(vec2 p, float r, float spring){ return p.y<spring ? max(abs(p.x)-r,-p.y) : length(vec2(p.x,p.y-spring))-r; }
float lit(vec2 c){ if(c.x<0.||c.y<0.||c.x>=cells.x||c.y>=cells.y) return 0.; return texelFetch(lights,ivec2(int(c.y*cells.x+c.x),0),0).r; }
void main(){
  vec2 s=vec2(at.x,1.-at.y)*size; float px=1./dpr;
  vec2 k=abs(s-size*.5)-size*.5+corner; float shape=length(max(k,0.))+min(max(k.x,k.y),0.)-corner, alpha=smoothstep(px*.6,-px*.6,shape); if(alpha<=0.) discard;
  vec2 p=s-grid.xy, cs=grid.zw/cells, c=floor(p/cs), q=p-c*cs; vec3 col=NIGHT;
  float inside=step(0.,p.y)*step(p.y,grid.w), fall=smoothstep(-cs.y*.7,cs.y*.45,p.y)*smoothstep(grid.w+cs.y*.5,grid.w-cs.y*.35,p.y)*mix(.55,1.,smoothstep(0.,cs.x*1.5,min(s.x,size.x-s.x)));
  /* Stone around the windows */
  vec2 b=vec2(p.x/52.+mod(floor(p.y/23.),2.)*.5,p.y/23.), id=floor(b), f=(abs(fract(b)-.5)-.5)*vec2(52.,23.); float seam=-max(f.x,f.y), r1=hash(id);
  vec3 stone=STONE*(.60+.55*r1)*(.72+.5*soft(p/70.))*(.88+.24*soft(p/3.1)); stone*=mix(.42,1.,smoothstep(.2,1.6,seam)); float top=fract(b.y)*23.; stone*=1.+.55*smoothstep(3.2,1.3,top)*smoothstep(.6,1.4,top);
  col+=stone*.42*fall;
  vec3 warm=stone*SAND/STONE;
  vec2 h=(p-hand); col+=warm*mix(GOLD,CREAM,.4)*power*1.5/(1.+dot(h,h)/9000.)*fall;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 n=c+vec2(i,j); float l=lit(n); if(l>.004){ vec2 z=(p-(n+.5)*cs-vec2(0.,cs.y*.02))/(cs.y*.62); col+=(warm*3.1+.003)*mix(GOLD,CREAM,.28)*l*exp(-dot(z,z)*1.9)*fall; } }
  if(inside>.5&&c.x>=0.&&c.x<cells.x&&c.y*cells.x+c.x<float(textureSize(lights,0).x)){
    float L=lit(c), r=min(cs.x*.30,cs.y*.265), spring=cs.y*.575-r; vec2 w=vec2(q.x-cs.x*.5,cs.y*.72-q.y); float d=arch(w,r,spring);
    /* The frame: a rounded band of lighter stone, lit from above */
    float band=r*.17, x=clamp(1.-abs(d-band*.5)/(band*.5),0.,1.), frame=smoothstep(band+px,band-px,d)*step(-r*.34,w.y);
    vec2 up=w.y>spring?normalize(vec2(w.x,w.y-spring)):vec2(sign(w.x),0.); float side=(d-band*.5)/(band*.5), slope=dot(up,vec2(-.5,.86))*side;
    vec3 ring=STONE*1.7*(.52+.34*slope+.16*x)*(.85+.3*soft(p/2.7)); ring+=GOLD*L*.16*smoothstep(band,0.,d);
    col=mix(col,ring,frame*(1.-smoothstep(px,-px,d)));
    float hole=smoothstep(px*.7,-px*.7,d);
    if(hole>0.){
      float deep=smoothstep(0.,-r*.30,arch(vec2(w.x+r*.07,w.y-r*.02),r*.98,spring)), near=length(vec2(w.x*1.15,(w.y-spring*.20)*.78))/r;
      float door=arch(vec2(w.x+r*.02,w.y),r*.35,spring*.34), open=smoothstep(px*.8,-px*.8,door);
      vec3 on=GOLD*(.95*exp(-near*1.45)+.13)*mix(1.45,1.,deep)*(.94+.12*soft(p/4.)); on=mix(on,GOLD*.10,.62*(1.-deep)*smoothstep(-.2,.7,-w.x/r)); on+=GOLD*1.1*exp(-max(door,0.)/r*7.); on=mix(on,mix(vec3(1.,.62,.26),vec3(1.35,1.05,.66),smoothstep(r*.9,0.,w.y))*1.12,open);
      vec3 off=mix(vec3(.0030,.0078,.0070),vec3(.0085,.0215,.0195),(1.-deep)*smoothstep(-.6,.8,w.x/r)); off+=STONE*.22*smoothstep(r*.05,-r*.02,door)*.8;
      float glow=L*L*(3.-2.*L); col=mix(col,mix(off,on,glow),hole);
    } else if(w.y<0.&&w.y>-r*.9){ float y=-w.y/r, wide=.34+y*.75, beam=smoothstep(wide,wide*.2,abs(w.x)/r)*exp(-y*2.6); col+=GOLD*L*beam*.34; }
  }
  o=finish(col,gl_FragCoord.xy,0.)*alpha;
}`;

export class WindowWall implements Scene {
  private program: Program | undefined;
  private vao: WebGLVertexArrayObject | undefined;
  private texture: WebGLTexture | undefined;
  private readonly lights: Float32Array;
  private readonly level: number[];
  private last = 0;
  private seen = 0;
  private power = 0;
  private moving = true;
  private frozen = false;
  private readonly still = calm();
  private pointer: { x: number; y: number } | null = null;
  private readonly hand = { x: 0, y: 0 };

  constructor(
    private readonly panel: HTMLElement,
    private readonly grid: HTMLElement,
    private readonly count: number,
    private readonly onLight: (levels: number[]) => void,
  ) {
    this.lights = new Float32Array(count * 4);
    this.level = Array.from({ length: count }, () => 0);
  }
  start(gl: WebGL2RenderingContext) {
    this.program = createProgram(gl, VERTEX, FRAGMENT);
    this.vao = gl.createVertexArray();
    this.texture = dataTexture(gl, this.count, 1, this.lights);
  }
  readonly isLive = () => this.moving && !this.frozen;

  move(x: number, y: number) {
    const box = this.grid.getBoundingClientRect();
    this.pointer = { x: (x - box.left) / box.width, y: (y - box.top) / box.height };
    if (this.power < 0.02) {
      this.hand.x = this.pointer.x * box.width;
      this.hand.y = this.pointer.y * box.height;
    }
    this.moving = true;
    wake();
  }
  leave() {
    this.pointer = null;
    this.moving = true;
    wake();
  }
  private columns() {
    return getComputedStyle(this.grid).gridTemplateColumns.split(' ').length;
  }
  private advance(dt: number, cols: number, box: DOMRect) {
    const rows = Math.ceil(this.count / cols);
    /* It starts once the first windows are really on the screen. */
    if (box.top < innerHeight * 0.75) this.seen += dt;
    /* The first window lights up, then a wave shows what the others will be. */
    const wave = this.still ? -9 : this.seen * 4.4 - 3;
    let moving = this.seen < 12;
    for (let i = 0; i < this.count; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const pass = Math.hypot(col, row * 1.25) - wave;
      const wait = 0.02 + 0.05 * (((i * 37) % 11) / 11);
      let to = i === 0 ? 1 : pass < 0 && pass > -3.2 ? step(0, -0.8, pass) * 0.96 : wait;
      if (this.pointer) {
        const dx = this.pointer.x * cols - col - 0.5;
        const dy = (this.pointer.y * rows - row - 0.5) * 1.2;
        to = Math.max(to, step(1.9, 0.3, Math.hypot(dx, dy)));
      }
      const rate = to > this.level[i]! ? 7 : 1.7;
      const next = this.level[i]! + (to - this.level[i]!) * Math.min(1, dt * rate);
      if (Math.abs(next - this.level[i]!) > 0.0004) moving = true;
      this.level[i] = clamp(next);
      this.lights[i * 4] = this.level[i]!;
    }
    const { hand, pointer } = this;
    const follow = Math.min(1, dt * 11);
    if (pointer) {
      hand.x += (pointer.x * box.width - hand.x) * follow;
      hand.y += (pointer.y * box.height - hand.y) * follow;
    }
    const power = this.power + ((pointer ? 1 : 0) - this.power) * Math.min(1, dt * 5);
    if (Math.abs(power - this.power) > 0.001) moving = true;
    this.power = power;
    this.onLight(this.level);
    this.moving = moving;
  }
  draw(gl: WebGL2RenderingContext, { framebuffer, viewport, ratio }: SceneTarget) {
    const now = performance.now();
    const dt = clamp((now - this.last) / 1000, 0.001, 0.05);
    this.last = now;
    const cols = this.columns();
    const box = this.grid.getBoundingClientRect();
    const panel = this.panel.getBoundingClientRect();
    if (!this.frozen) this.advance(dt, cols, box);
    const p = this.program!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(...viewport);
    gl.bindVertexArray(this.vao!);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    p.use();
    bind(gl, p, { lights: this.texture! });
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.count, 1, gl.RGBA, gl.FLOAT, this.lights);
    gl.uniform2f(p.at('size'), panel.width, panel.height);
    gl.uniform4f(p.at('grid'), box.left - panel.left, box.top - panel.top, box.width, box.height);
    gl.uniform2f(p.at('cells'), cols, Math.ceil(this.count / cols));
    gl.uniform2f(p.at('hand'), this.hand.x, this.hand.y);
    gl.uniform1f(p.at('power'), this.power);
    gl.uniform1f(p.at('dpr'), ratio);
    gl.uniform1f(p.at('corner'), parseFloat(getComputedStyle(this.panel).borderRadius) || 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  /** For screenshots. */
  still_(seconds: number, x?: number, y?: number) {
    if (x !== undefined) this.pointer = { x, y: y ?? 0 };
    this.seen = 0;
    const box = this.grid.getBoundingClientRect();
    for (let i = 0; i < seconds * 30; i++) this.advance(1 / 30, this.columns(), box);
    this.frozen = true;
    wake();
  }
}
