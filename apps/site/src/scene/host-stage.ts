import { bind, createProgram, dataTexture, type Program } from './gl';
import { HOST_COUNT, HOST_POINTS, hostShape, type HostShape } from './hosts';
import HostsWorker from './hosts.worker?worker&inline';
import { calm, clamp } from './math';

const VERTEX = `
uniform sampler2D posA, posB, lookA, lookB; uniform int cols, stride; uniform float f, base, dpr, unit, time, aspect, enter; uniform vec2 turn; out vec4 col;
const vec3 deep=vec3(.045,.090,.082), mid=vec3(.170,.392,.350), pale=vec3(.745,.850,.795), ember=vec3(.898,.500,.200), glow=vec3(1.,.940,.800);
float eased(float x){ x=clamp(x,0.,1.); return x*x*x*(x*(x*6.-15.)+10.); }
vec3 flow(vec3 q){ return vec3(sin(q.y*2.7+q.z*1.9+time*.35), sin(q.z*2.3+q.x*3.1-time*.28), sin(q.x*2.9+q.y*2.1+time*.31)); }
vec3 shade(float tone,float warm){ vec3 cool=tone<.5?mix(deep,mid,smoothstep(0.,.5,tone)):mix(mid,pale,(tone-.5)*2.); vec3 c=mix(cool,ember,smoothstep(.04,.42,warm)); return mix(c,glow,smoothstep(.45,.92,warm)); }
void main(){
  int id=gl_VertexID*stride; ivec2 at=ivec2(id%cols,id/cols);
  vec4 a=texelFetch(posA,at,0), b=texelFetch(posB,at,0), la=texelFetch(lookA,at,0), lb=texelFetch(lookB,at,0);
  float r=a.w; vec3 rand=fract(vec3(r*91.7,r*517.3,r*1733.1)); float order=.5+.24*a.x-.2*a.y+.16*(rand.x-.5);
  float t=eased(f*2.1-1.1*clamp(order,0.,1.)), m=4.*t*(1.-t);
  vec3 p=mix(a.xyz,b.xyz,t), n=flow(p*1.15+rand*.3); p+=n*m*(.2+.2*rand.y)+(rand-.5)*m*.3;
  float g=eased(enter*1.8-.8*rand.z); p=mix(normalize(rand-.5+.001)*(1.4+rand.x*1.6)+n*.4,p,g);
  vec4 l=t>.2+.6*rand.z?lb:la; p+=n*(.0015+.009*(1.-l.w));
  float still=(1.-smoothstep(0.,.22,m))*smoothstep(.93,1.,g);
  float c=cos(turn.x), s=sin(turn.x); p=vec3(c*p.x+s*p.z,p.y-.04,-s*p.x+c*p.z); c=cos(turn.y); s=sin(turn.y); p=vec3(p.x,c*p.y-s*p.z,s*p.y+c*p.z); p.z-=4.6; if(base>.5) p.z-=.022;
  float k=3.5*min(1.,aspect), w=k/aspect; gl_Position=vec4(p.x*w,p.y*k,(-12.04*p.z-.96)/11.96,-p.z);
  vec3 color=shade(clamp(l.x+step(.975,rand.y)*(1.-l.y)*.2,0.,1.),l.y); if(base<.5) color*=1.+(rand.y-.5)*mix(.2,.1,smoothstep(.1,.6,l.y));
  float size=base>.5?.0190*l.w*still:.0050*max(.5,l.z)*(.72+.45*rand.x*rand.x)*mix(1.,.86+.5*step(.93,rand.z),m)*g;
  size*=unit*dpr*k*.5*sqrt(float(stride)/(base>.5?3.:1.))/-p.z; col=vec4(color,1.); gl_PointSize=max(1.,size); if(size<.1) gl_Position=vec4(2.,2.,2.,1.);
}`;
const FRAGMENT = `in vec4 col; out vec4 o; void main(){ vec2 d=gl_PointCoord-.5; if(dot(d,d)>.26) discard; o=col; }`;

export class HostStage {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: Program;
  private readonly shapes: [WebGLTexture, WebGLTexture][] = [];
  private from = 0;
  private to = 0;
  private f = 1;
  private next: number | null = null;
  private enter = 0;
  private time = 0;
  private last = 0;
  private frame = 0;
  private stride = 1;
  private slow = 0;
  private visible = false;
  private closed = false;
  private readonly turn = { x: -0.5, y: 0.2, tx: -0.5 };
  private readonly still = calm();
  private readonly watcher: IntersectionObserver;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    gl.bindVertexArray(gl.createVertexArray());
    this.program = createProgram(gl, VERTEX, FRAGMENT);
    let started = false;
    this.watcher = new IntersectionObserver(
      ([entry]) => {
        this.visible = entry?.isIntersecting ?? false;
        if (this.visible && !started) {
          started = true;
          this.load();
        }
        this.wake();
      },
      { rootMargin: '30%' },
    );
    this.watcher.observe(canvas);
  }
  private load() {
    const add = ({ index, pos, look }: HostShape) => {
      if (this.closed) return;
      const { cols, rows } = HOST_POINTS;
      this.shapes[index] = [
        dataTexture(this.gl, cols, rows, pos),
        dataTexture(this.gl, cols, rows, look, true),
      ];
      this.wake();
    };
    const here = () => {
      for (let i = 0; i < HOST_COUNT; i++) if (!this.shapes[i]) add(hostShape(i));
    };
    try {
      const worker = new HostsWorker();
      worker.onmessage = (event: MessageEvent<HostShape>) => {
        add(event.data);
        if (event.data.index === HOST_COUNT - 1) worker.terminate();
      };
      worker.onerror = here;
    } catch {
      here();
    }
  }
  show(index: number) {
    if (this.f < 1) this.next = index;
    else if (index !== this.to) {
      this.from = this.to;
      this.to = index;
      this.f = this.still ? 1 : 0;
    }
    this.wake();
  }
  lean(x: number) {
    this.turn.tx = -0.5 + x * 0.42;
    this.wake();
  }
  dispose() {
    this.closed = true;
    cancelAnimationFrame(this.frame);
    this.watcher.disconnect();
  }
  private readonly wake = () => {
    if (!this.frame && this.visible && !this.closed && this.shapes[0])
      this.frame = requestAnimationFrame(this.tick);
  };
  private readonly tick = (now: number) => {
    this.frame = 0;
    const gap = now - this.last;
    this.last = now;
    if (gap < 400 && this.enter > 0.2 && this.stride < 4) {
      this.slow = gap > 27 ? this.slow + 1 : Math.max(0, this.slow - 2);
      if (this.slow > 24) {
        this.stride *= 2;
        this.slow = 0;
      }
    }
    const dt = Math.min(0.034, gap / 1000 || 0.016);
    if (!this.still) this.time += dt;
    if (this.shapes[this.to]) this.f = Math.min(1, this.f + dt / 1.5);
    this.enter = this.still ? 1 : Math.min(1, this.enter + dt / 1.8);
    this.turn.x += (this.turn.tx - this.turn.x) * Math.min(1, dt * 4);
    if (this.f >= 1 && this.next !== null) {
      const next = this.next;
      this.next = null;
      this.show(next);
    }
    this.draw();
    const quiet = this.still && this.f >= 1 && Math.abs(this.turn.tx - this.turn.x) < 0.002;
    if (!quiet) this.wake();
  };
  private draw() {
    const { gl, canvas, program: p } = this;
    const dpr = Math.min(devicePixelRatio || 1, this.stride > 1 ? 1.5 : 2);
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const b = this.shapes[this.to] ?? this.shapes[this.from] ?? this.shapes[0]!;
    const a = this.shapes[this.from] ?? b;
    gl.viewport(0, 0, w, h);
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    p.use();
    bind(gl, p, { posA: a[0], posB: b[0], lookA: a[1], lookB: b[1] });
    gl.uniform1i(p.at('cols'), HOST_POINTS.cols);
    gl.uniform1f(p.at('f'), clamp(this.f));
    gl.uniform1f(p.at('time'), this.time);
    gl.uniform1f(p.at('dpr'), dpr);
    gl.uniform1f(p.at('unit'), canvas.clientHeight);
    gl.uniform1f(p.at('aspect'), w / h);
    gl.uniform1f(p.at('enter'), this.enter);
    gl.uniform2f(
      p.at('turn'),
      this.turn.x + (this.still ? 0 : Math.sin(this.time * 0.42) * 0.06),
      this.turn.y,
    );
    const count = HOST_POINTS.cols * HOST_POINTS.rows;
    for (const base of [1, 0]) {
      const stride = base ? 3 * this.stride : this.stride;
      gl.uniform1f(p.at('base'), base);
      gl.uniform1i(p.at('stride'), stride);
      gl.drawArrays(gl.POINTS, 0, Math.floor(count / stride));
    }
  }
  /** For screenshots. */
  still_(index: number) {
    this.from = this.to = index;
    this.f = this.enter = 1;
    this.visible = false;
    if (this.shapes[index]) this.draw();
    return Boolean(this.shapes[index]);
  }
}
