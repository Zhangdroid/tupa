/* A house front that can be pulled sideways. Every window is an app, and no two neighbors match. */
import { type Scene, type SceneTarget, wake } from '@tupa/controls';
import { bind, createProgram, dataTexture, type Program } from './gl';
import { drawIcons, SHEET } from './icons';
import { calm, clamp, step } from './math';
import { NOISE, OUTPUT } from './shaders';

export const ROWS = 3;
const VERTEX = `out vec2 at; void main(){ at=vec2(gl_VertexID&1,gl_VertexID>>1); gl_Position=vec4(at*2.-1.,0.,1.); }`;
const FRAGMENT = `in vec2 at; out vec4 o; uniform vec2 size, cells, hand; uniform vec4 grid; uniform float corner, power, dpr; uniform sampler2D lights, icons;
${NOISE}${OUTPUT}
const vec3 GOLD=vec3(1.,.40,.10), CREAM=vec3(1.,.80,.50), STONE=vec3(.034,.070,.063), SAND=vec3(.082,.066,.050), NIGHT=vec3(.0036,.0102,.0092);
float box(vec2 p, vec2 b, float r){ vec2 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
/* The openings, with the sill at y 0: an arch, a round window, one with shutters and a pointed one. */
float opening(vec2 p, float r, int kind){
  if(kind==1) return length(p-vec2(0.,r*.98))-r*.96;
  if(kind==2) return max(box(p-vec2(0.,r*.92),vec2(r*.74,r*.98),r*.05),-p.y);
  if(kind==3){ float s=r*.72, a=r*.75; return p.y<s?max(abs(p.x)-r*.88,-p.y):length(vec2(abs(p.x)+a,p.y-s))-(r*.88+a); }
  float s=r*1.02; return p.y<s?max(abs(p.x)-r*.94,-p.y):length(vec2(p.x,p.y-s))-r*.94;
}
float lit(vec2 c){ if(c.x<0.||c.y<0.||c.x>=cells.x||c.y>=cells.y) return 0.; return texelFetch(lights,ivec2(int(c.x*cells.y+c.y),0),0).r; }
void main(){
  vec2 s=vec2(at.x,1.-at.y)*size; float px=1./dpr;
  vec2 k=abs(s-size*.5)-size*.5+corner; float shape=length(max(k,0.))+min(max(k.x,k.y),0.)-corner, alpha=smoothstep(px*.6,-px*.6,shape); if(alpha<=0.) discard;
  vec2 p=s-grid.xy, cs=grid.zw/cells, c=floor(p/cs), q=p-c*cs; vec3 col=NIGHT;
  float inside=step(0.,p.y)*step(p.y,grid.w), fall=smoothstep(-cs.y*.55,cs.y*.25,p.y)*smoothstep(grid.w+cs.y*.35,grid.w-cs.y*.2,p.y)*mix(.35,1.,smoothstep(0.,cs.x*.9,min(s.x,size.x-s.x)));
  /* Stone around the windows */
  vec2 b=vec2(p.x/84.+mod(floor(p.y/37.),2.)*.5,p.y/37.), id=floor(b), f=(abs(fract(b)-.5)-.5)*vec2(84.,37.); float seam=-max(f.x,f.y), r1=hash(id);
  vec3 stone=STONE*(.66+.45*r1)*(.72+.5*soft(p/95.))*(.90+.20*soft(p/3.4)); stone*=mix(.40,1.,smoothstep(.3,2.2,seam)); float top=fract(b.y)*37.; stone*=1.+.50*smoothstep(4.2,1.8,top)*smoothstep(.8,1.8,top);
  vec3 warm=stone*SAND/STONE; col+=stone*.42*fall;
  vec2 h=p-hand; col+=warm*mix(GOLD,CREAM,.4)*power*1.3/(1.+dot(h,h)/16000.)*fall;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 n=c+vec2(i,j); float l=lit(n); if(l>.004){ vec2 z=(p-(n+.5)*cs+vec2(0.,cs.y*.03))/(cs.y*.60); col+=(warm*3.0+.003)*mix(GOLD,CREAM,.28)*l*exp(-dot(z,z)*2.1)*fall; } }
  if(inside>.5&&c.x>=0.&&c.x<cells.x){
    float n=c.x*cells.y+c.y, L=lit(c), glow=L*L*(3.-2.*L), r=min(cs.x*.36,cs.y*.335); int kind=int(mod(c.x+c.y*2.+floor(c.x/4.)*c.y,4.)); vec2 w=vec2(q.x-cs.x*.5,cs.y*.775-q.y); float d=opening(w,r,kind), v=hash(vec2(n,7.));
    /* Shutters, folded back against the wall */
    if(kind==2){ vec2 u=vec2(abs(w.x)-r*1.155,w.y-r*.92); float e=box(u,vec2(r*.27,r*.98),r*.03), slats=abs(fract(w.y/(r*.115))-.5)*2.; if(e<px){ float frame=smoothstep(-r*.055,-r*.045,e); vec3 leaf=STONE*mix(.55+.75*slats,1.5,frame)*vec3(.9,1.05,1.05); leaf+=leaf*GOLD*3.*L*smoothstep(r*.4,-r*.27,u.x); col=mix(col*.55,leaf,smoothstep(px,-px,e)); } else col*=mix(.62,1.,smoothstep(0.,r*.12,e)); }
    /* The frame: a rounded band of lighter stone, lit from above */
    float band=r*(kind==2?.085:.135), x=clamp(1.-abs(d-band*.5)/(band*.5),0.,1.), ring_=smoothstep(band+px,band-px,d)*(kind==1?1.:step(0.,w.y));
    vec2 up=normalize(vec2(dFdx(d),-dFdy(d))*vec2(1.,-1.)+1e-6); float side=(d-band*.5)/(band*.5), slope=dot(normalize(vec2(w.x,w.y-r)),vec2(-.45,.89))*side;
    vec3 ring=STONE*1.75*(.55+.36*slope+.16*x)*(.88+.24*soft(p/2.9)); ring+=GOLD*L*.17*smoothstep(band,0.,d);
    col*=mix(.66,1.,max(ring_,smoothstep(band,band+r*.16,d))); col=mix(col,ring,ring_*(1.-smoothstep(px,-px,d)));
    float hole=smoothstep(px*.7,-px*.7,d);
    if(hole>0.){
      float deep=smoothstep(0.,-r*.17,opening(vec2(w.x+r*.055,w.y-r*.02),r,kind)), near=length(vec2(w.x*.9,(w.y-r*.42)*.86))/r;
      vec3 tone=mix(mix(vec3(1.,.36,.13),vec3(1.,.50,.16),v),vec3(1.,.62,.32),step(.72,v));
      vec3 on=tone*(1.25*exp(-near*1.05)+.10)*(.95+.10*soft(p/5.)); on+=vec3(1.,.70,.34)*.62*exp(-near*near*3.2);
      vec3 off=mix(vec3(.0034,.0088,.0080),vec3(.0070,.0180,.0165),exp(-near*1.2));
      /* Thin bars, far enough behind to stay quiet */
      float bars=kind==3?min(abs(w.x),abs(w.y-r*.72)):kind==1?min(abs(w.x),abs(w.y-r*.98)):kind==2?min(abs(w.x),abs(w.y-r*1.20)):abs(w.y-r*1.02); if(kind==0&&w.y>r*1.02) bars=min(bars,abs(w.x)); float bar=smoothstep(r*.022+px,r*.022-px,bars); on*=1.-.52*bar; off*=1.+1.1*bar;
      /* What the app is about stands on the sill, dark against the light. */
      float tall=r*(kind==1?1.50:1.48); vec2 t=vec2(w.x/tall+.5,1.-(w.y-r*(kind==1?.26:-.13))/tall), cell=vec2(mod(n,${SHEET}.),floor(n/${SHEET}.));
      if(t.x>0.&&t.x<1.&&t.y>0.&&t.y<1.){ vec2 uv=(cell+t)/${SHEET}.; float a=texture(icons,uv).a, halo=textureLod(icons,uv+vec2(-.002,-.004),4.).a, rim=clamp(a-texture(icons,uv+vec2(0.,-.0035)).a,0.,1.); on=mix(on*(1.-.30*halo),vec3(.030,.013,.006)+tone*.30*rim,a*.96); off=mix(off*(1.-.3*halo),vec3(.0150,.0350,.0315)+.02*rim,a*.8); }
      on=mix(on,tone*.12,.70*(1.-deep)*smoothstep(-.5,.6,-w.x/r+.15)); off*=mix(.6,1.,deep); col=mix(col,mix(off,on,glow),hole);
    }
    /* Sill, and light that falls off it */
    if(kind!=1){ float e=box(w-vec2(0.,-r*.055),vec2(r*(kind==2?.90:1.14),r*.060),r*.02), lipped=smoothstep(-r*.05,r*.0,w.y); if(w.y<-r*.1&&w.y>-r*.5) col*=mix(.6,1.,min(1.,smoothstep(-r*.1,-r*.34,w.y)+smoothstep(r*.8,r*1.2,abs(w.x)))); col=mix(col,STONE*(1.05+1.5*lipped)+GOLD*L*(.05+.30*lipped)*exp(-w.x*w.x/(r*r)*1.2),smoothstep(px,-px,e)); }
  }
  o=finish(col,gl_FragCoord.xy,0.)*alpha;
}`;

export class WindowWall implements Scene {
  private program: Program | undefined;
  private vao: WebGLVertexArrayObject | undefined;
  private texture: WebGLTexture | undefined;
  private icons: WebGLTexture | undefined;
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
  /** How far the wall has been pulled, its speed, and where a button sends it. */
  private x = 0;
  private speed = 0;
  private goal: number | null = null;
  private held = false;

  constructor(
    private readonly panel: HTMLElement,
    private readonly grid: HTMLElement,
    private readonly count: number,
    private readonly onLight: (levels: number[]) => void,
    private readonly onEnds: (atStart: boolean, atEnd: boolean) => void,
  ) {
    this.lights = new Float32Array(count * 4);
    this.level = Array.from({ length: count }, () => 0);
  }
  start(gl: WebGL2RenderingContext) {
    this.program = createProgram(gl, VERTEX, FRAGMENT);
    this.vao = gl.createVertexArray();
    this.texture = dataTexture(gl, this.count, 1, this.lights);
    this.icons = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.icons);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, drawIcons());
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  readonly isLive = () => this.moving && !this.frozen;
  private touch() {
    this.moving = true;
    wake();
  }

  move(x: number, y: number) {
    const box = this.grid.getBoundingClientRect();
    this.pointer = { x: x - this.panel.getBoundingClientRect().left, y: y - box.top };
    if (this.power < 0.02) {
      this.hand.x = x - box.left;
      this.hand.y = this.pointer.y;
    }
    this.touch();
  }
  leave() {
    this.pointer = null;
    this.touch();
  }
  /** Pulls the wall by some pixels. `speed` is what it keeps when let go. */
  pull(distance: number, speed = 0) {
    const [least, most] = this.ends();
    const past = this.x > most || this.x < least;
    this.goal = null;
    this.x += distance * (past ? 0.35 : 1);
    this.speed = speed;
    this.touch();
  }
  hold(held: boolean) {
    this.held = held;
    this.touch();
  }
  /** Moves by about a screen. */
  page(direction: 1 | -1) {
    const cell = this.cell();
    const by = Math.max(1, Math.floor((this.panel.clientWidth * 0.7) / cell)) * cell;
    this.goal = clamp((this.goal ?? this.x) - by * direction, ...this.ends());
    this.speed = 0;
    this.touch();
  }
  private cell() {
    return this.grid.offsetWidth / Math.ceil(this.count / ROWS);
  }
  private ends(): [number, number] {
    const room = this.panel.clientWidth - this.grid.offsetLeft * 2 - this.grid.offsetWidth;
    return [Math.min(0, room), 0];
  }
  private slide(dt: number) {
    const [least, most] = this.ends();
    const before = this.x;
    if (this.goal !== null) {
      this.x += (this.goal - this.x) * (this.still ? 1 : Math.min(1, dt * 6));
      if (Math.abs(this.goal - this.x) < 0.3) [this.x, this.goal] = [this.goal, null];
    } else if (!this.held) {
      this.x += this.speed * dt;
      this.speed *= Math.exp(-dt * 3.6);
      const edge = clamp(this.x, least, most);
      if (edge !== this.x) {
        this.x += (edge - this.x) * Math.min(1, dt * 12);
        this.speed *= Math.exp(-dt * 14);
        if (Math.abs(edge - this.x) < 0.3) this.x = edge;
      }
      if (Math.abs(this.speed) < 4) this.speed = 0;
    }
    this.grid.style.transform = `translate3d(${this.x}px,0,0)`;
    this.onEnds(this.x > most - 2, this.x < least + 2);
    return Math.abs(before - this.x) > 0.01 || this.speed !== 0 || this.goal !== null;
  }
  private advance(dt: number) {
    let moving = this.slide(dt);
    const box = this.grid.getBoundingClientRect();
    const left = this.panel.getBoundingClientRect().left;
    const cell = this.cell();
    const tall = box.height / ROWS;
    /* It starts once the first windows are really on the screen. */
    if (box.top < innerHeight * 0.75) this.seen += dt;
    /* The first window lights up, then a wave shows what the others will be. */
    const wave = this.still ? -9 : this.seen * 3.4 - 2.4;
    if (this.seen < 8) moving = true;
    const at = this.pointer && { x: this.pointer.x + left - box.left, y: this.pointer.y };
    for (let i = 0; i < this.count; i++) {
      const col = Math.floor(i / ROWS);
      const row = i % ROWS;
      const pass = col + row * 0.7 - wave;
      const wait = 0.02 + 0.05 * (((i * 37) % 11) / 11);
      let to =
        i === 0 ? 1 : pass < 0 && pass > -3 ? step(0, -0.7, pass) * step(-3, -2, pass) : wait;
      /* A few stay lit, so the wall never looks empty. */
      if (i > 0 && pass < -1.5 && (i * 7) % 11 < 3) to = Math.max(to, 0.82);
      if (at) {
        const dx = at.x / cell - col - 0.5;
        const dy = at.y / tall - row - 0.45;
        to = Math.max(to, step(0.95, 0.35, Math.hypot(dx, dy)));
      }
      const rate = to > this.level[i]! ? 7 : 1.8;
      const next = this.level[i]! + (to - this.level[i]!) * Math.min(1, dt * rate);
      if (Math.abs(next - this.level[i]!) > 0.0004) moving = true;
      this.level[i] = clamp(next);
      this.lights[i * 4] = this.level[i]!;
    }
    const { hand } = this;
    if (at) {
      const follow = Math.min(1, dt * 11);
      hand.x += (at.x - hand.x) * follow;
      hand.y += (at.y - hand.y) * follow;
    }
    const power = this.power + ((at ? 1 : 0) - this.power) * Math.min(1, dt * 5);
    if (Math.abs(power - this.power) > 0.001) moving = true;
    this.power = power;
    this.onLight(this.level);
    this.moving = moving || this.held;
  }
  draw(gl: WebGL2RenderingContext, { framebuffer, viewport, ratio }: SceneTarget) {
    const now = performance.now();
    const dt = clamp((now - this.last) / 1000, 0.001, 0.05);
    this.last = now;
    if (!this.frozen) this.advance(dt);
    const box = this.grid.getBoundingClientRect();
    const panel = this.panel.getBoundingClientRect();
    const p = this.program!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(...viewport);
    gl.bindVertexArray(this.vao!);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    p.use();
    bind(gl, p, { icons: this.icons!, lights: this.texture! });
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.count, 1, gl.RGBA, gl.FLOAT, this.lights);
    gl.uniform2f(p.at('size'), panel.width, panel.height);
    gl.uniform4f(p.at('grid'), box.left - panel.left, box.top - panel.top, box.width, box.height);
    gl.uniform2f(p.at('cells'), Math.ceil(this.count / ROWS), ROWS);
    gl.uniform2f(p.at('hand'), this.hand.x, this.hand.y);
    gl.uniform1f(p.at('power'), this.power);
    gl.uniform1f(p.at('dpr'), ratio);
    gl.uniform1f(p.at('corner'), parseFloat(getComputedStyle(this.panel).borderRadius) || 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  /** For screenshots. */
  still_(seconds: number, x = 0) {
    this.seen = 0;
    this.x = x;
    for (let i = 0; i < seconds * 30; i++) this.advance(1 / 30);
    this.frozen = true;
    wake();
  }
}
