/* A wall of arched windows. Each one is an app: lit when it exists, waiting when it does not. */
import { createProgram, dataTexture, bind, type Program } from './gl';
import { calm, clamp, step } from './math';

const VERTEX = `out vec2 at; void main(){ at=vec2(gl_VertexID&1,gl_VertexID>>1); gl_Position=vec4(at*2.-1.,0.,1.); }`;
const FRAGMENT = `in vec2 at; out vec4 o; uniform vec2 size, cells; uniform float px, time; uniform sampler2D lights;
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float soft(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
const vec3 deep=vec3(.028,.062,.057), mid=vec3(.112,.262,.234), pale=vec3(.50,.66,.60), ember=vec3(.905,.485,.180), glow=vec3(1.,.945,.840);
vec3 heat(float w){ return w<.5?mix(ember*.35,ember,w*2.):mix(ember,glow,(w-.5)*2.); }
float arch(vec2 p, float r, float spring){ return p.y<spring ? max(abs(p.x)-r,-p.y) : length(vec2(p.x,p.y-spring))-r; }
float lit(vec2 c){ if(c.x<0.||c.y<0.||c.x>=cells.x||c.y>=cells.y) return 0.; return texelFetch(lights,ivec2(int(c.y*cells.x+c.x),0),0).r; }
void main(){
  vec2 p=vec2(at.x,1.-at.y)*size, cs=size/cells, c=floor(p/cs), q=p-c*cs; float n=hash(floor(gl_FragCoord.xy/px)), n2=hash(floor(gl_FragCoord.xy/px)+31.7);
  float r=min(cs.x*.31,cs.y*.27); vec2 w=vec2(q.x-cs.x*.5,cs.y*.72-q.y); float spring=cs.y*.60-r;
  float d=arch(w,r,spring), L=lit(c), u=r;
  float cloud=soft(p/90.)*.6+soft(p/31.)*.4;
  float tone=.30+cloud*.16; vec2 b=vec2(p.x/44.+mod(floor(p.y/19.),2.)*.5,p.y/19.); vec2 bf=abs(fract(b)-.5); tone+=(hash(floor(b))-.5)*.12-(bf.x>.482||bf.y>.455?.10:0.);
  tone+=(n-.5)*.16; vec3 col=mix(deep,mid,clamp(tone,0.,1.));
  float rim=smoothstep(u*.20,u*.17,d); col=mix(col,mix(mid,pale,.12+.22*step(w.x,0.)+(n-.5)*.2),rim*.75);
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 k=c+vec2(i,j); float l=lit(k); if(l>.01){ vec2 z=(p-(k+.5)*cs-vec2(0.,cs.y*.06))/vec2(cs.x,cs.y); float e=exp(-dot(z,z)*5.5); col+=ember*e*l*.17*(.8+.4*n); } }
  if(d<0.){
    float in2=arch(vec2(w.x+u*.10,w.y-u*.02),r*.86,spring*.99); vec2 dq=vec2(w.x+u*.02,w.y);
    float door=arch(dq,r*.36,spring*.30); float near=exp(-length(vec2(w.x*1.1,(w.y-spring*.25)*.8))/u*.95);
    float warm=near*1.1*(.86+.28*n); vec3 on=heat(clamp(warm,0.,1.)); if(door<0.) on=glow*(.94+.1*n); else if(door<u*.05) on=heat(.55);
    if(in2>0.) on=mix(on,mix(mid,ember,.35),.65);
    vec3 off=mix(vec3(.014,.030,.028),vec3(.040,.090,.082),clamp(w.y/(spring+r),0.,1.)*.7+(n-.5)*.35); if(in2>0.) off=mix(off,mid,.45); if(door<0.) off=mix(off,mid,.35+.2*n);
    float gate=smoothstep(n2*.75,n2*.75+.25,L); col=mix(off,on*(.62+.38*L),gate);
  } else if(w.y<0.&&w.y>-u*.75){ float k=-w.y/(u*.75), wide=r*(.42+k*.8); float beam=smoothstep(wide,wide*.3,abs(w.x))*(1.-k); col=mix(col,heat(.72),beam*L*.62*step(n2,.35+beam)); }
  float fall=smoothstep(0.,26.,size.y-p.y)*smoothstep(-6.,cs.y*.20,p.y);
  vec3 night=vec3(.039,.078,.072); fall=clamp(fall*1.35-.35*cloud*(1.-fall),0.,1.); col=mix(night*(.94+.12*n),col,step(n2,fall));
  o=vec4(col,1.);
}`;

export class WindowWall {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: Program;
  private readonly lights: Float32Array;
  private readonly texture: WebGLTexture;
  private readonly level: number[];
  private frame = 0;
  private last = 0;
  private time = 0;
  private visible = false;
  private seen = 0;
  private closed = false;
  private readonly still = calm();
  private pointer: { x: number; y: number } | null = null;
  private readonly watcher: IntersectionObserver;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly count: number,
    private readonly columns: () => number,
    private readonly onLight: (levels: number[]) => void,
  ) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    gl.bindVertexArray(gl.createVertexArray());
    this.program = createProgram(gl, VERTEX, FRAGMENT);
    this.lights = new Float32Array(count * 4);
    this.level = Array.from({ length: count }, () => 0);
    this.texture = dataTexture(gl, count, 1, this.lights);
    this.watcher = new IntersectionObserver(([entry]) => {
      this.visible = entry?.isIntersecting ?? false;
      this.wake();
    });
    this.watcher.observe(canvas);
    addEventListener('resize', this.wake);
  }
  move(x: number, y: number) {
    const box = this.canvas.getBoundingClientRect();
    this.pointer = { x: (x - box.left) / box.width, y: (y - box.top) / box.height };
    this.wake();
  }
  leave() {
    this.pointer = null;
    this.wake();
  }
  dispose() {
    this.closed = true;
    cancelAnimationFrame(this.frame);
    this.watcher.disconnect();
    removeEventListener('resize', this.wake);
  }
  private readonly wake = () => {
    if (!this.frame && this.visible && !this.closed) this.frame = requestAnimationFrame(this.tick);
  };
  private readonly tick = (now: number) => {
    this.frame = 0;
    const dt = Math.min(0.05, (now - this.last) / 1000 || 0.016);
    this.last = now;
    if (this.advance(dt)) this.wake();
    this.draw();
  };
  private advance(dt: number) {
    const cols = this.columns();
    const rows = Math.ceil(this.count / cols);
    if (!this.still) this.time += dt;
    this.seen += dt;
    /* The first window lights up, then a wave shows what the others will be. */
    const wave = this.still ? -9 : this.seen * 5.2 - 3;
    let moving = this.seen < 12;
    for (let i = 0; i < this.count; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const far = Math.hypot(col, row * 1.25);
      const pass = far - wave;
      let to =
        i === 0
          ? 1
          : pass < 0 && pass > -3.4
            ? 0.92
            : 0.05 + 0.1 * (((i * 37) % 11) / 11) * (pass < 0 ? 1 : 0);
      if (this.pointer) {
        const dx = (this.pointer.x * cols - col - 0.5) * 1.0;
        const dy = (this.pointer.y * rows - row - 0.5) * 1.2;
        to = Math.max(to, step(1.75, 0.35, Math.hypot(dx, dy)));
      }
      const rate = to > this.level[i]! ? 7 : 1.5;
      const next = this.level[i]! + (to - this.level[i]!) * Math.min(1, dt * rate);
      if (Math.abs(next - this.level[i]!) > 0.0006) moving = true;
      this.level[i] = clamp(next);
      this.lights[i * 4] = this.level[i]!;
    }
    this.onLight(this.level);
    return moving;
  }
  private draw() {
    const { gl, canvas, program: p } = this;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const cols = this.columns();
    gl.viewport(0, 0, w, h);
    p.use();
    bind(gl, p, { lights: this.texture });
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.count, 1, gl.RGBA, gl.FLOAT, this.lights);
    gl.uniform2f(p.at('size'), canvas.clientWidth, canvas.clientHeight);
    gl.uniform2f(p.at('cells'), cols, Math.ceil(this.count / cols));
    gl.uniform1f(p.at('px'), Math.max(1, Math.round(dpr * 0.6)));
    gl.uniform1f(p.at('time'), this.time);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  /** For screenshots. */
  still_(seconds: number, x?: number, y?: number) {
    this.visible = false;
    if (x !== undefined) this.pointer = { x, y: y ?? 0 };
    for (let i = 0; i < seconds * 30; i++) this.advance(1 / 30);
    this.draw();
  }
}
