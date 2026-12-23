/*
 * A house front, one band of stone for each floor. The floors drift past each other, and the pointer
 * takes all of them along when it nears a side. Every window is an app.
 */
import { type Scene, type SceneTarget, wake } from '@tupa/controls';
import { bind, createProgram, dataTexture, noiseTile, type Program } from './gl';
import { drawIcons, SHEET } from './icons';
import { calm, clamp, step } from './math';
import { GRAIN, OUTPUT } from './shaders';

export const ROWS = 3;
/** The names are drawn this large, in pixels, two for each on the page. */
const PLATE = { w: 256, h: 48, across: 5 };
/** How fast the floors move by themselves, and at most, in pixels a second. */
const DRIFT = [13, -10, 15];
const FAST = 760;
const VERTEX = `out vec2 at; void main(){ at=vec2(gl_VertexID&1,gl_VertexID>>1); gl_Position=vec4(at*2.-1.,0.,1.); }`;
const FRAGMENT = `in vec2 at; out vec4 o; uniform vec2 size, cells, cell, hand; uniform vec3 slide; uniform float topAt, corner, power, dpr, plates; uniform sampler2D lights, icons, names;
${GRAIN}${OUTPUT}
const vec3 GOLD=vec3(1.,.40,.10), CREAM=vec3(1.,.80,.50), STONE=vec3(.034,.070,.063), SAND=vec3(.082,.066,.050), NIGHT=vec3(.0036,.0102,.0092);
float box(vec2 p, vec2 b, float r){ vec2 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
/* The openings, with the sill at y 0: an arch, a round window, one with shutters and a pointed one. */
float opening(vec2 p, float r, int kind){
  if(kind==1) return length(p-vec2(0.,r*.98))-r*.96;
  if(kind==2) return max(box(p-vec2(0.,r*.92),vec2(r*.74,r*.98),r*.05),-p.y);
  if(kind==3){ float s=r*.72, a=r*.75; return p.y<s?max(abs(p.x)-r*.88,-p.y):length(vec2(abs(p.x)+a,p.y-s))-(r*.88+a); }
  float s=r*1.02; return p.y<s?max(abs(p.x)-r*.94,-p.y):length(vec2(p.x,p.y-s))-r*.94;
}
float lit(float col, float row){ if(row<0.||row>=cells.y) return 0.; return texelFetch(lights,ivec2(int(mod(col,cells.x)*cells.y+row),0),0).r; }
void main(){
  vec2 s=vec2(at.x,1.-at.y)*size; float px=1./dpr, high=cell.y*cells.y;
  vec2 k=abs(s-size*.5)-size*.5+corner; float shape=length(max(k,0.))+min(max(k.x,k.y),0.)-corner, alpha=smoothstep(px*.6,-px*.6,shape); if(alpha<=0.) discard;
  vec3 col=NIGHT; float y=s.y-topAt, fall=smoothstep(-cell.y*.55,cell.y*.25,y)*smoothstep(high+cell.y*.35,high-cell.y*.2,y)*mix(.35,1.,smoothstep(0.,cell.x*.9,min(s.x,size.x-s.x)));
  if(fall>0.){
  float row=floor(y/cell.y), on_=clamp(row,0.,cells.y-1.); vec2 cs=cell, p=vec2(s.x-slide[int(on_)],y), c=vec2(floor(p.x/cs.x),row), q=p-c*cs;
  /* Stone, six courses to a floor, with a ledge where two floors meet */
  float tall_=cs.y/6., line_=floor(p.y/tall_); vec2 b=vec2(p.x/84.+mod(line_,2.)*.5,p.y/tall_), id=floor(b), f=(abs(fract(b)-.5)-.5)*vec2(84.,tall_); float seam=-max(f.x,f.y), r1=hash(id+on_*7.);
  float ledge=q.y-cs.y+5., under=q.y; bool first=row<=0.;
  vec3 stone=STONE*(.66+.45*r1)*(.72+.5*soft(p/95.))*(.90+.20*soft(p/3.4)); stone*=mix(.40,1.,smoothstep(.3,2.2,seam)); float top=fract(b.y)*tall_; stone*=1.+.50*smoothstep(4.2,1.8,top)*smoothstep(.8,1.8,top);
  if(ledge>0.&&row>=0.&&row<cells.y-1.) stone=STONE*(1.75-.16*ledge)*(.86+.24*soft(p/3.1)); else if(!first) stone*=mix(.42,1.,smoothstep(0.,15.,under));
  vec3 warm=stone*SAND/STONE; col+=stone*.42*fall;
  vec2 h=vec2(s.x,y)-hand; col+=warm*mix(GOLD,CREAM,.4)*power*1.3/(1.+dot(h,h)/16000.)*fall;
  for(int j=-1;j<=1;j++){ float r=row+float(j); if(r<0.||r>=cells.y) continue; float x=s.x-slide[int(r)], m=floor(x/cs.x); for(int i=-1;i<=1;i++){ float l=lit(m+float(i),r); if(l>.004){ vec2 z=(vec2(x,y)-(vec2(m+float(i),r)+.5)*cs+vec2(0.,cs.y*.03))/(cs.y*.60); col+=(warm*3.0+.003)*mix(GOLD,CREAM,.28)*l*exp(-dot(z,z)*2.1)*fall; } } }
  if(row>=0.&&row<cells.y){
    c.x=mod(c.x,cells.x); float n=c.x*cells.y+c.y, L=lit(c.x,c.y), glow=L*L*(3.-2.*L), r=min(cs.x*.36,cs.y*.325); int kind=int(mod(c.x+c.y*2.+floor(c.x/4.)*c.y,4.)); vec2 w=vec2(q.x-cs.x*.5,cs.y*.755-q.y); float d=opening(w,r,kind), v=hash(vec2(n,7.));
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
      if(kind==1){ float shelf=w.y-r*.30, board=smoothstep(px,-px,shelf); on*=mix(1.,.10,board); off*=mix(1.,1.7,board*smoothstep(-r*.05,-r*.03,shelf)); }
      /* What the app is about stands on the sill, dark against the light. Its own small light never goes out. */
      float tall=r*(kind==1?1.12:1.26); vec2 t=vec2(w.x/tall+.5,1.-(w.y-r*(kind==1?.30:0.))/tall), at_=vec2(mod(n,${SHEET}.),floor(n/${SHEET}.));
      if(t.x>.01&&t.x<.99&&t.y>.01&&t.y<1.){
        vec2 uv=(at_+t)/${SHEET}.; vec2 ink=texture(icons,uv).rg; float halo=textureLod(icons,uv+vec2(-.002,-.004),4.).r, rim=clamp(ink.r-texture(icons,uv+vec2(0.,-.004)).r,0.,1.);
        on=mix(on*(1.-.28*halo),mix(vec3(.040,.016,.006),vec3(.016,.007,.004),t.y)+tone*.34*rim,ink.r); on=mix(on,CREAM*1.02,ink.g);
        off=mix(off*(1.-.3*halo),vec3(.0175,.0400,.0360)*(1.15-.3*t.y)+.018*rim,ink.r); off=mix(off,GOLD*.30+CREAM*.05,ink.g);
      }
      on=mix(on,tone*.12,.70*(1.-deep)*smoothstep(-.5,.6,-w.x/r+.15)); off*=mix(.6,1.,deep); col=mix(col,mix(off,on,glow),hole);
    }
    /* Sill, and the shadow under it */
    if(kind!=1){ float e=box(w-vec2(0.,-r*.055),vec2(r*(kind==2?.90:1.14),r*.060),r*.02), lipped=smoothstep(-r*.05,r*.0,w.y); if(w.y<-r*.1&&w.y>-r*.5) col*=mix(.6,1.,min(1.,smoothstep(-r*.1,-r*.34,w.y)+smoothstep(r*.8,r*1.2,abs(w.x)))); col=mix(col,STONE*(1.05+1.5*lipped)+GOLD*L*(.05+.30*lipped)*exp(-w.x*w.x/(r*r)*1.2),smoothstep(px,-px,e)); }
    /* The name, cut through a plate of stone so the light of the window shows in the letters */
    vec2 t=vec2(w.x,q.y-cs.y*.872); vec2 half_=vec2(texelFetch(lights,ivec2(int(n),0),0).g+13.,12.5); float e=box(t,half_,4.);
    if(e<9.){
      col*=mix(.55,1.,smoothstep(-2.,8.,box(t-vec2(0.,3.),half_,5.)));
      if(e<1.){
        float edge=smoothstep(-2.6,-.6,e); vec3 slab=STONE*(1.02+.16*soft(p/2.7))*(1.-.10*t.y/half_.y); slab=mix(slab,STONE*(t.y<0.?2.3:.62),edge*.8); slab+=slab*GOLD*L*2.6*smoothstep(half_.y,-half_.y,t.y);
        vec2 u=(vec2(mod(n,${PLATE.across}.),floor(n/${PLATE.across}.))+vec2(t.x/${PLATE.w / 2}.+.5,t.y/${PLATE.h / 2}.+.5))/vec2(${PLATE.across}.,plates);
        float ink=texture(names,u).r; vec3 letters=mix(vec3(.30,.36,.31)*.62,vec3(1.,.70,.36)*.98,glow);
        slab=mix(slab,letters,ink); slab+=GOLD*.05*glow*ink; col=mix(col,slab,smoothstep(px,-px,e));
      }
    }
  }
  }
  o=finish(col,gl_FragCoord.xy,0.)*alpha;
}`;

export class WindowWall implements Scene {
  private program: Program | undefined;
  private vao: WebGLVertexArrayObject | undefined;
  private textures: Record<string, WebGLTexture> = {};
  private names: string[] = [];
  private written = false;
  private readonly count: number;
  private readonly columns: number;
  /** For each window: how bright it is, and half the width of its name. */
  private readonly lights: Float32Array;
  private readonly level: number[];
  /** Where each floor is, and how fast it moves. */
  private readonly at = [0, 0, 0];
  private readonly speed = [...DRIFT];
  /** Pixels that a key or the wheel still has to move the wall. */
  private todo = 0;
  private held = false;
  private thrown = 0;
  private last = 0;
  private seen = 0;
  private power = 0;
  private nap = 0;
  private touched = 0;
  private frozen = false;
  private readonly still = calm();
  private pointer: { x: number; y: number; steers: boolean } | null = null;
  private readonly hand = { x: 0, y: 0 };

  constructor(
    private readonly panel: HTMLElement,
    private readonly wall: HTMLElement,
    names: string[],
  ) {
    this.count = names.length;
    this.columns = Math.ceil(names.length / ROWS);
    this.level = names.map(() => 0);
    this.lights = new Float32Array(this.count * 4);
    this.setNames(names);
  }
  start(gl: WebGL2RenderingContext) {
    this.program = createProgram(gl, VERTEX, FRAGMENT);
    this.vao = gl.createVertexArray();
    this.written = false;
    this.textures = {
      lights: dataTexture(gl, this.count, 1, this.lights),
      icons: this.sheet(gl, drawIcons()),
      grain: noiseTile(gl),
    };
  }
  private sheet(gl: WebGL2RenderingContext, picture: HTMLCanvasElement, old?: WebGLTexture) {
    const texture = old ?? gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }
  setNames(names: string[]) {
    this.names = names;
    this.written = false;
    /* The font may still be on its way. */
    void document.fonts.load('650 27px "Tupa Rounded"', names.join('')).then(() => {
      this.written = false;
      this.touch();
    });
    this.touch();
  }
  private write(gl: WebGL2RenderingContext) {
    this.written = true;
    const canvas = document.createElement('canvas');
    canvas.width = PLATE.w * PLATE.across;
    canvas.height = PLATE.h * Math.ceil(this.count / PLATE.across);
    const c = canvas.getContext('2d')!;
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = '#fff';
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    this.names.forEach((name, i) => {
      c.font = `${i ? 600 : 750} 27px "Tupa Rounded", "PingFang SC", sans-serif`;
      c.letterSpacing = '0.6px';
      const x = ((i % PLATE.across) + 0.5) * PLATE.w;
      c.fillText(name, x, Math.floor(i / PLATE.across) * PLATE.h + 33.5);
      this.lights[i * 4 + 1] = c.measureText(name).width / 4;
    });
    this.textures.names = this.sheet(gl, canvas, this.textures.names);
  }
  /** Slow drifting needs only half the frames. */
  readonly isLive = () => {
    clearTimeout(this.nap);
    if (this.frozen) return false;
    const now = performance.now();
    const quick = now - this.touched < 900 || this.seen < 6 || this.held;
    if (quick || this.speed.some((speed) => Math.abs(speed) > 40) || Math.abs(this.todo) > 1)
      return true;
    if (!this.still) this.nap = window.setTimeout(() => wake(1), 24);
    return false;
  };
  private touch() {
    this.touched = performance.now();
    wake();
  }

  /** `steers` is true for a mouse: near a side it takes the wall along. */
  move(x: number, y: number, steers: boolean) {
    const box = this.wall.getBoundingClientRect();
    this.pointer = { x: x - this.panel.getBoundingClientRect().left, y: y - box.top, steers };
    if (this.power < 0.02) [this.hand.x, this.hand.y] = [this.pointer.x, this.pointer.y];
    this.touch();
  }
  leave() {
    this.pointer = null;
    this.touch();
  }
  /** Pulls the wall by some pixels. `speed` is what it keeps when let go. */
  pull(distance: number, speed = 0) {
    this.at.forEach((_, row) => (this.at[row]! += distance));
    this.todo = 0;
    this.thrown = speed;
    this.touch();
  }
  hold(held: boolean) {
    this.held = held;
    this.touch();
  }
  /** Moves on by a few windows. */
  page(direction: 1 | -1) {
    this.todo -= direction * this.cell().w * 3;
    this.touch();
  }
  dispose() {
    this.frozen = true;
    clearTimeout(this.nap);
  }
  private cell() {
    const h = this.wall.clientHeight / ROWS;
    return { w: h * 0.93, h };
  }
  private slide(dt: number) {
    /* -1 at the left side, 1 at the right side, 0 over the middle third. */
    const { pointer } = this;
    const from = pointer?.steers ? (pointer.x / this.panel.clientWidth) * 2 - 1 : 0;
    const side = this.still || this.held ? 0 : Math.sign(from) * step(0.28, 1, Math.abs(from));
    const jump = this.still ? this.todo : this.todo * Math.min(1, dt * 6);
    this.todo -= jump;
    this.thrown *= Math.exp(-dt * 3);
    for (let row = 0; row < ROWS; row++) {
      const drift = this.still || this.held ? 0 : DRIFT[row]! * (1 - Math.abs(side));
      const to = drift - side * Math.abs(side) * FAST;
      this.speed[row]! += (to - this.speed[row]!) * Math.min(1, dt * 3.5);
      if (this.held) this.speed[row] = 0;
      this.at[row]! += (this.speed[row]! + (this.held ? 0 : this.thrown)) * dt + jump;
    }
  }
  private advance(dt: number) {
    this.slide(dt);
    const box = this.wall.getBoundingClientRect();
    const cell = this.cell();
    const wide = this.columns * cell.w;
    /* It starts once the first windows are really on the screen. */
    if (box.top < innerHeight * 0.75) this.seen += dt;
    const wave = this.still ? 99 : this.seen * 3.4 - 1;
    for (let i = 0; i < this.count; i++) {
      const col = Math.floor(i / ROWS);
      const row = i % ROWS;
      /* Where the middle of this window is now. The wall repeats, so look at the nearest copy. */
      const x = (col + 0.5) * cell.w + this.at[row]!;
      const seen = x - Math.floor((x + cell.w) / wide) * wide;
      const pass = seen / cell.w + row * 0.7 - wave;
      /* The first app is there, so its window stays lit. A wave goes over the others and leaves no
         more than embers, because they are ideas. */
      const some = 0.62 + 0.38 * Math.sin(this.seen * 0.23 + i * 2.4);
      const stays = (i * 7) % 11 < 5 ? step(0.35, 0.75, some) * 0.2 : 0;
      let to = i === 0 ? 1 : pass > 0 ? 0.02 : Math.max(step(-3, -2, pass) * 0.5, stays, 0.03);
      if (this.pointer) {
        const near = this.pointer.x - seen;
        const dx = (near - Math.round(near / wide) * wide) / cell.w;
        const dy = this.pointer.y / cell.h - row - 0.45;
        to = Math.max(to, step(0.95, 0.35, Math.hypot(dx, dy)));
      }
      const rate = to > this.level[i]! ? 6 : 1.6;
      this.level[i] = clamp(this.level[i]! + (to - this.level[i]!) * Math.min(1, dt * rate));
      this.lights[i * 4] = this.level[i]!;
    }
    const { hand, pointer } = this;
    if (pointer) {
      const follow = Math.min(1, dt * 11);
      hand.x += (pointer.x - hand.x) * follow;
      hand.y += (pointer.y - hand.y) * follow;
    }
    this.power += ((pointer ? 1 : 0) - this.power) * Math.min(1, dt * 5);
  }
  draw(gl: WebGL2RenderingContext, { framebuffer, viewport, ratio }: SceneTarget) {
    const now = performance.now();
    const dt = clamp((now - this.last) / 1000, 0.001, 0.05);
    this.last = now;
    if (!this.written) this.write(gl);
    if (!this.frozen) this.advance(dt);
    const panel = this.panel.getBoundingClientRect();
    const cell = this.cell();
    const p = this.program!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(...viewport);
    gl.bindVertexArray(this.vao!);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    p.use();
    bind(gl, p, this.textures);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.textures.lights!);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.count, 1, gl.RGBA, gl.FLOAT, this.lights);
    const [a, b, c] = this.at as [number, number, number];
    gl.uniform2f(p.at('size'), panel.width, panel.height);
    gl.uniform2f(p.at('cells'), this.columns, ROWS);
    gl.uniform2f(p.at('cell'), cell.w, cell.h);
    gl.uniform3f(p.at('slide'), a, b, c);
    gl.uniform1f(p.at('topAt'), this.wall.getBoundingClientRect().top - panel.top);
    gl.uniform1f(p.at('plates'), Math.ceil(this.count / PLATE.across));
    gl.uniform2f(p.at('hand'), this.hand.x, this.hand.y);
    gl.uniform1f(p.at('power'), this.power);
    gl.uniform1f(p.at('dpr'), ratio);
    gl.uniform1f(p.at('corner'), parseFloat(getComputedStyle(this.panel).borderRadius) || 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  /** For screenshots: runs the wall for some seconds and stops. */
  still_(seconds: number, x = 0) {
    this.seen = 0;
    this.at.fill(0);
    for (let i = 0; i < seconds * 30; i++) this.advance(1 / 30);
    this.at.forEach((_, row) => (this.at[row]! += x));
    this.frozen = true;
    wake();
  }
}
