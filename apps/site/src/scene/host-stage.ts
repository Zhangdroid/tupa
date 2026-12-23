/*
 * Four places Tupa can live, each with the same lit door. The models are distance fields, so one
 * flows into the next as a solid. A still picture gathers a few dozen slightly shifted frames,
 * which gives clean edges and soft shadows, and then nothing is drawn until something changes.
 *
 * Tracing costs the graphics chip a lot. So the page shows a picture of the first view, made by
 * models/stills.mjs, and nothing is traced before someone moves or changes the model, nor while the
 * page scrolls.
 */
import { Strain } from '@tupa/controls';
import { bind, dataTexture, prepareProgram, type Program } from './gl';
import { calm, clamp } from './math';
import { NOISE, OUTPUT } from './shaders';
import { Turn, turnable } from './turn';

export const VERTEX = `out vec2 at; void main(){ at=vec2(gl_VertexID&1,gl_VertexID>>1); gl_Position=vec4(at*2.-1.,0.,1.); }`;

/** Shapes 0 to 3 are the laptop, the storage box, the rack and the cloud. 4 is an egg, 5 a doorway with a letter. */
export const TRACE = `in vec2 at; out vec4 o; uniform int from, to; uniform float f, aspect; uniform vec2 turn, size, shift; uniform vec3 lamp;
${NOISE}
const vec3 GOLD=vec3(1.,.42,.11), CREAM=vec3(1.,.86,.60);
float box(vec3 p, vec3 b, float r){ vec3 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r; }
float box2(vec2 p, vec2 b, float r){ vec2 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
float arch(vec2 p, float r, float spring){ return p.y<spring ? max(abs(p.x)-r,-p.y) : length(vec2(p.x,p.y-spring))-r; }
float join(float a, float b, float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*h*k/6.; }
float cut(float a, float b, float k){ return -join(-a,b,k); }
/* The doorway of each shape: middle at the foot, front, depth, half width, height of the straight part */
struct Door { vec2 foot; float deep, r, spring; };
Door door(int s){ if(s==1) return Door(vec2(-.48,.56),.21,.215,.50); if(s==5) return Door(vec2(-.80,.275),.34,.34,.80); if(s==2) return Door(vec2(-.735,.47),.19,.165,.33); return Door(vec2(-.5,.665),.24,.170,.29); }
float carve(vec3 p, int s, float d){ Door k=door(s); vec3 q=p-vec3(0.,k.foot); return cut(d,max(arch(q.xy,k.r,k.spring),-q.z-k.deep),.022); }
/* The letter, held in the air in front of the door */
vec3 note(vec3 p){ p-=vec3(.34,-.02,.72); float c=cos(-.16), s=sin(-.16); p=vec3(c*p.x+s*p.y,-s*p.x+c*p.y,p.z); c=cos(.34); s=sin(.34); p=vec3(c*p.x-s*p.z,p.y,s*p.x+c*p.z); c=cos(-.24); s=sin(-.24); return vec3(p.x,c*p.y-s*p.z,s*p.y+c*p.z); }
vec3 lid(vec3 p){ p-=vec3(0.,-.548,-.43); float c=cos(.24), s=sin(.24); return vec3(p.x,c*p.y-s*p.z,s*p.y+c*p.z); }
float shape(vec3 p, int s){
  if(s==0){
    float d=box(p-vec3(0.,-.585,.19),vec3(1.,.033,.63),.030); d=cut(d,box(p-vec3(0.,-.548,-.03),vec3(.88,.010,.315),.008),.006);
    vec3 q=lid(p); return min(d,min(box(q-vec3(0.,.645,0.),vec3(1.,.635,.021),.020),box(q-vec3(0.,.0,-.004),vec3(.62,.022,.020),.018)));
  }
  if(s==1){
    float d=box(p-vec3(0.,-.02,0.),vec3(.67,.60,.56),.085); if(d>.12) return d;
    float seams=max(min(abs(abs(p.x)-.295),abs(p.y-.42))-.0045,-p.z+.545); d=cut(d,max(seams,max(abs(p.x)-.60,abs(p.y+.02)-.54)),.010);
    vec2 v=vec2(abs(p.x)-.445,p.y-.02); float k=clamp(floor(v.y/.052+.5),-7.,5.); d=cut(d,max(box2(v-vec2(0.,k*.052),vec2(.088,.0085),.008),-p.z+.535),.008);
    vec3 g=vec3(abs(p.x)-.5,p.y+.625,abs(p.z)-.4); return min(carve(p,1,d),max(length(g.xz)-.06,abs(g.y)-.022)-.004);
  }
  if(s==2){
    float y=p.y+.63, k=clamp(floor(y/.29+.5),0.,5.); vec3 u=vec3(p.x,y-k*.29,p.z); float d=box(u,vec3(.52,.136,.47),.018);
    if(d<.1){ float i=clamp(floor((p.x-.28)/.040+.5),-4.,4.); d=cut(d,max(box2(vec2(p.x-.28-i*.040,u.y),vec2(.0095,.074),.009),-p.z+.44),.006); }
    d=carve(p,2,min(d,box(p-vec3(0.,-.60,.10),vec3(.30,.16,.355),.01))); vec3 e=vec3(abs(p.x)-.595,p.y-.085,abs(p.z)-.44); d=min(d,box(e,vec3(.030,.90,.030),.012));
    return min(d,min(box(p-vec3(0.,.984,0.),vec3(.63,.026,.49),.020),box(p-vec3(0.,-.800,0.),vec3(.63,.020,.49),.016)));
  }
  if(s==3){
    float d=length(p-vec3(-.76,-.20,0.))-.35; d=join(d,length(p-vec3(-.34,.10,-.06))-.47,.13); d=join(d,length(p-vec3(.22,.20,-.09))-.55,.13); d=join(d,length(p-vec3(.76,-.13,0.))-.41,.13);
    d=join(d,length(p-vec3(.02,-.16,.12))-.50,.13); d=join(d,length(p-vec3(-.46,-.22,.20))-.34,.12); d=join(d,length(p-vec3(.50,-.20,.20))-.36,.12);
    d=cut(d,p.y+.5,.10); float porch=max(arch(p.xy-vec2(0.,-.5),.212,.29),abs(p.z-.45)-.205)-.012; return carve(p,3,join(d,porch,.10));
  }
  if(s==5){
    float d=max(arch(p.xy-vec2(0.,-.80),.62,.98),abs(p.z)-.24)-.035; d=cut(d,abs(max(arch(p.xy-vec2(0.,-.80),.50,.98),-p.z+.20))-.006,.012); d=min(carve(p,5,d),box(p-vec3(0.,-.845,.16),vec3(.80,.045,.56),.018));
    return min(d,box(note(p),vec3(.36,.235,.014),.012));
  }
  return length(p-vec3(0.,-.22,0.))-.40;
}
float mixed(vec3 p){ float x=clamp(f*1.7-.7*clamp((p.y+.8)/1.8,0.,1.),0.,1.); return x*x*x*(x*(x*6.-15.)+10.); }
float map(vec3 p){ float t=mixed(p); if(t<=0.) return shape(p,from); if(t>=1.) return shape(p,to); return mix(shape(p,from),shape(p,to),t)*.72; }
struct Paint { vec3 color, shine; float gloss; };
vec3 lit(vec2 q, float r, float spring, float width){ float d=arch(q,r*.50,spring*.46); return mix(GOLD*(.20+1.5*exp(-max(d,0.)/r*3.6)),mix(CREAM,vec3(1.,.66,.28),smoothstep(0.,r*2.,q.y)*.55)*1.9,smoothstep(width,-width,d)); }
Paint inside(vec3 p, vec3 n, int s, Paint m){
  Door k=door(s); vec3 q=p-vec3(0.,k.foot); if(arch(q.xy,k.r,k.spring)>.012||q.z<-k.deep-.02||q.z>.02) return m;
  float back=(q.z+k.deep)/k.deep; m.gloss=0.; m.color*=.5;
  if(n.z>.7&&back<.1) m.shine=lit(q.xy,k.r,k.spring,.002); else m.shine=GOLD*(.05+1.15*exp(-back*2.7))*(q.y<.03?1.5:1.);
  return m;
}
Paint paint(vec3 p, vec3 n, int s){
  vec3 green=vec3(.026,.052,.046);
  if(s==0){
    Paint m=Paint(vec3(.40,.385,.35),vec3(0.),.45); vec3 q=lid(p);
    if(q.y>.02&&q.z>.012&&n.z>.3){
      m=Paint(vec3(.012,.016,.015),vec3(0.),.9); vec2 v=q.xy-vec2(0.,.645); float e=box2(v,vec2(.955,.590),.018);
      if(e<0.){
        vec2 w=q.xy-vec2(0.,.055), b=vec2(w.x/.24+mod(floor(w.y/.105),2.)*.5,w.y/.105), g=(abs(fract(b)-.5)-.5)*vec2(.24,.105); float a=arch(w,.29,.46), near=length(vec2(w.x,(w.y-.32)*.8));
        vec3 wall=vec3(.020,.048,.042)*(.7+.6*hash(floor(b)))*mix(.35,1.,smoothstep(.001,.007,-max(g.x,g.y))); wall+=wall/vec3(.020,.048,.042)*vec3(.085,.066,.048)*mix(GOLD,CREAM,.30)*3.6*exp(-near*2.6); wall=mix(wall,vec3(.05,.105,.092)+GOLD*.05,smoothstep(.030,.026,a));
        m.shine=mix(wall,lit(w,.29,.46,.003),smoothstep(.002,-.002,a)); m.color=vec3(0.);
      }
    } else if(p.y>-.60&&p.y<-.54&&n.y>.5){
      vec2 k=p.xz-vec2(0.,-.03); if(box2(k,vec2(.878,.313),.01)<0.){
        float row=floor((k.y+.313)/.1043); vec2 c=vec2((k.x+.878)/.1254+(row==5.?0.:row*.0),(k.y+.313)/.1043); vec2 g=(fract(c)-.5)*vec2(.1254,.1043); if(row==5.&&c.x>4.&&c.x<10.) g=vec2(k.x+.878-7.*.1254,g.y)-vec2(0.); float w=row==5.&&c.x>4.&&c.x<10.?.369:.0555;
        float d=box2(g,vec2(w,.0445),.013); m=Paint(mix(vec3(.030,.038,.036),vec3(.30,.29,.265),smoothstep(-.001,.002,d)),vec3(0.),.15);
      } else { float d=box2(p.xz-vec2(0.,.545),vec2(.30,.185),.022); m.color*=1.-.22*smoothstep(.0035,.001,abs(d)); }
    }
    float spill=exp(-length(vec2(p.x*1.1,p.z+.42))*2.3)*step(p.y,-.53)*max(n.y,0.); m.shine+=m.color*GOLD*spill*1.6; return m;
  }
  if(s==1){
    Paint m=Paint(green*1.15,vec3(0.),.35); if(n.z>.5&&p.z>.5){ vec2 v=vec2(abs(p.x)-.147,p.y-.48); vec2 w=vec2(abs(p.x)-.445,p.y-.48); float d=min(length(v),length(w)); m.shine=vec3(1.,.60,.24)*1.5*smoothstep(.0125,.0095,d); m.color*=mix(.4,1.,smoothstep(.016,.020,d)); }
    return inside(p,n,1,m);
  }
  if(s==2){
    float y=p.y+.63, k=clamp(floor(y/.29+.5),0.,5.); bool rail=abs(p.x)>.535||p.y>.957||p.y<-.775; Paint m=Paint(rail?vec3(.36,.345,.31):green*(.92+.22*hash(vec2(k,3.))),vec3(0.),rail?.45:.35);
    if(!rail&&n.z>.5&&p.z>.46){ vec2 v=vec2(p.x+.435,y-k*.29); float i=clamp(floor(v.x/.062+.5),0.,3.), d=length(v-vec2(i*.062,.0)); float on=step(.45,hash(vec2(i,k*7.+1.))); m.shine=mix(vec3(.05,.10,.09),vec3(1.,.60,.24)*1.5,on)*smoothstep(.0145,.0115,d); m.color*=mix(.4,1.,smoothstep(.018,.022,d)); }
    return inside(p,n,2,m);
  }
  if(s==5){
    vec3 q=note(p); if(box(q,vec3(.36,.235,.014),.012)<.004){
      Paint m=Paint(vec3(.64,.60,.51),vec3(0.),.08); if(q.z>0.){
        vec2 u=vec2(abs(q.x),q.y); float flap=abs(u.y-(.215-(1.-u.x/.36)*.235))/1.2, low=abs(u.y+.215-(1.-u.x/.36)*.17)/1.2; m.color*=1.-.34*smoothstep(.0055,.001,min(flap,u.y<0.?low:1.)); m.color*=.94+.06*smoothstep(-.02,.02,u.y-(.215-(1.-u.x/.36)*.235));
        float seal=length(q.xy-vec2(0.,-.01))-.062; if(seal<.002){ m.color=mix(m.color,vec3(.46,.17,.045)*mix(1.,.72,smoothstep(-.014,-.010,seal)),smoothstep(.002,-.001,seal)); m.gloss=.35; float w=arch(q.xy-vec2(0.,-.042),.021,.024); m.color=mix(m.color,vec3(.95,.72,.42),smoothstep(.0015,-.0015,w)); }
      }
      return m;
    }
    return inside(p,n,5,Paint(p.y<-.79?vec3(.36,.345,.31):green*1.15,vec3(0.),.30));
  }
  if(s==3) return inside(p,n,3,Paint(vec3(.60,.575,.52),vec3(0.),.0));
  return Paint(vec3(.60,.575,.52),vec3(0.),.2);
}
vec3 normal(vec3 p){ vec2 e=vec2(1.,-1.)*.0009; return normalize(e.xyy*map(p+e.xyy)+e.yyx*map(p+e.yyx)+e.yxy*map(p+e.yxy)+e.xxx*map(p+e.xxx)); }
float shadow(vec3 p, vec3 l, float soft){ float t=.012, s=1.; for(int i=0;i<30;i++){ float h=map(p+l*t); s=min(s,.5+.5*h/(soft*t)); if(s<=0.||t>2.8) break; t+=clamp(h,.012,.22); } s=max(s,0.); return s*s*(3.-2.*s); }
float open(vec3 p, vec3 n, float reach){ float a=0., w=1.; for(int i=1;i<=5;i++){ float h=reach*float(i)/5.; a+=(h-map(p+n*h))*w; w*=.72; } return clamp(1.-a*1.15/reach*.42,0.,1.); }
float foot(int s){ return s==0?-.622:s==1?-.651:s==2?-.822:s==3?-.516:s==5?-.890:-.66; }
void main(){
  vec2 v=(at*size+shift)/size*2.-1.; float k=3.5*min(1.,aspect); vec3 ro=vec3(0.,0.,4.6), rd=normalize(vec3(v.x*aspect/k,v.y/k,-1.));
  float c=cos(turn.y), s=sin(turn.y); ro=vec3(ro.x,c*ro.y+s*ro.z,-s*ro.y+c*ro.z); rd=vec3(rd.x,c*rd.y+s*rd.z,-s*rd.y+c*rd.z); c=cos(turn.x); s=sin(turn.x); ro=vec3(c*ro.x-s*ro.z,ro.y,s*ro.x+c*ro.z); rd=vec3(c*rd.x-s*rd.z,rd.y,s*rd.x+c*rd.z); ro.y+=.06;
  float e=smoothstep(0.,1.,f), ground=mix(foot(from),foot(to),e), floorAt=rd.y<0.?(ground-ro.y)/rd.y:1e3, t=2.6, far=min(floorAt,6.8); bool hit=false;
  float b=dot(ro,rd), h=b*b-dot(ro,ro)+1.75*1.75; if(h>0.){ t=max(t,-b-sqrt(h)); far=min(far,-b+sqrt(h)); for(int i=0;i<110;i++){ float d=map(ro+rd*t); if(d<.0006*t){ hit=true; break; } t+=d; if(t>far) break; } }
  vec3 l=normalize(lamp);
  if(hit){
    vec3 p=ro+rd*t, n=normal(p); float m=mixed(p); Paint a=paint(p,n,m<.5?from:to); if(m>.02&&m<.98){ Paint z=paint(p,n,m<.5?to:from); float w=m<.5?m:1.-m; a.color=mix(a.color,z.color,w); a.shine=mix(a.shine,z.shine,w); }
    float ao=open(p+n*.002,n,.22), sh=shadow(p+n*.004,l,.10), nl=max(dot(n,l),0.), sky=.5+.5*n.y; vec3 r=reflect(rd,n), half_=normalize(l-rd); float fr=pow(1.-max(dot(n,-rd),0.),5.);
    vec3 col=a.color*(vec3(1.,.93,.82)*1.55*nl*sh+mix(vec3(.34,.28,.21),vec3(.66,.70,.72),sky)*ao*.62+vec3(.5,.42,.32)*max(-dot(n,l),0.)*.22*ao);
    float window=smoothstep(.15,.75,r.y)*smoothstep(1.2,-.2,r.x); col+=(vec3(.62,.64,.62)*window*.30*(.10+.9*fr)+vec3(1.,.92,.80)*pow(max(dot(n,half_),0.),60.)*.32*sh)*a.gloss*ao; col+=vec3(.72,.70,.64)*fr*.16*ao;
    col+=a.shine; if((m<.5?from:to)==3) col+=GOLD*.30*exp(-length((p-vec3(0.,-.42,.86))*vec3(1.,1.25,.9))*4.4)*ao;
    o=vec4(col,1.); return;
  }
  if(floorAt>50.){ o=vec4(0.); return; }
  vec3 p=ro+rd*floorAt; p.y+=.003; float edge=smoothstep(1.9,.7,length(p.xz*vec2(.92,1.05))); vec2 side=1.-abs(at*2.-1.); edge*=smoothstep(0.,.20,side.x)*smoothstep(0.,.10,side.y); if(edge<=0.){ o=vec4(0.); return; }
  float sh=shadow(p,l,.16), ao=open(p,vec3(0.,1.,0.),.42), dark=(1.-sh)*.34+(1.-ao)*.42;
  /* Light falls out of the door and fans over the ground. */
  float beam=0.; for(int i=0;i<2;i++){ int id=i==0?from:to; float w=i==0?1.-e:e; if(id==0||id==4||w<=0.) continue; Door d=door(id); float z=p.z-d.foot.y, wide=d.r*(.92+max(z,0.)*1.15); beam+=w*smoothstep(-.06,.05,z)*exp(-max(z,0.)*2.5)*smoothstep(wide*1.35,wide*.45,abs(p.x)); }
  dark=clamp(dark*edge,0.,.8)*(1.-.75*min(beam,1.)); float warm=clamp(beam*.78*edge,0.,1.); o=vec4(vec3(.040,.040,.032)*dark+vec3(1.,.55,.20)*1.05*warm,dark+warm*(1.-dark));
}`;
export const SHOW = `in vec2 at; out vec4 o; uniform sampler2D picture; ${NOISE}${OUTPUT} void main(){ vec4 c=texture(picture,at); if(c.a<.002){ o=vec4(0.); return; } o=finish(c.rgb/c.a,gl_FragCoord.xy,0.)*c.a; }`;

const FRAMES = 32;
/** How far the eye is above it. */
export const UP = 0.2;
/** Tracing starts again this long after the page stood still, in milliseconds. */
const REST = 160;
/** Points that spread evenly over a square, whatever their number. */
export const spread = (i: number): [number, number] => [
  ((i * 0.7548776662) % 1) - 0.5,
  ((i * 0.5698402909) % 1) - 0.5,
];

export class HostStage {
  private readonly gl: WebGL2RenderingContext;
  private readonly strain: Strain;
  private trace: Program | undefined;
  private show_: Program | undefined;
  private picture: WebGLTexture | undefined;
  private film: WebGLFramebuffer | undefined;
  private from = 0;
  private to = 0;
  private f = 1;
  private next: number | null = null;
  private last = 0;
  private frame = 0;
  private gathered = 0;
  private scale = 1;
  private slow = 0;
  private visible = false;
  private closed = false;
  private coming: ReturnType<typeof prepareProgram>[] | undefined;
  private scrolled = 0;
  private pause = 0;
  private readonly turn: Turn;
  private readonly letGo: () => void;
  private readonly still = calm();
  private readonly watchers: (IntersectionObserver | ResizeObserver)[];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    first = 0,
    facing = -0.36,
  ) {
    this.from = this.to = first;
    this.turn = new Turn(facing);
    const gl = canvas.getContext('webgl2', { antialias: false, depth: false });
    if (
      !gl?.getExtension('EXT_color_buffer_float') &&
      !gl?.getExtension('EXT_color_buffer_half_float')
    )
      throw new Error('This browser cannot draw the models');
    this.gl = gl;
    this.strain = new Strain(gl);
    const seen = new IntersectionObserver(
      ([entry]) => {
        this.visible = entry?.isIntersecting ?? false;
        this.wake();
      },
      { threshold: 0.2 },
    );
    const sized = new ResizeObserver(() => {
      if (!this.picture) return;
      this.gathered = 0;
      this.wake();
    });
    seen.observe(canvas);
    sized.observe(canvas);
    this.watchers = [seen, sized];
    addEventListener('scroll', this.onScroll, { passive: true });
    this.letGo = turnable(canvas, this.turn, () => {
      this.prepare();
      this.gathered = 0;
      this.wake();
    });
  }
  private readonly onScroll = () => {
    this.scrolled = performance.now();
  };
  /** Gets the programs ready. Call it when the pointer comes near. */
  prepare() {
    if (this.coming) return;
    this.coming = [TRACE, SHOW].map((body) => prepareProgram(this.gl, VERTEX, body));
    this.gl.flush();
  }
  show(index: number) {
    this.prepare();
    if (this.f < 1) this.next = index;
    else if (index !== this.to) {
      this.from = this.to;
      this.to = index;
      this.f = this.still ? 1 : 0;
      this.gathered = 0;
    }
    this.wake();
  }
  dispose() {
    this.closed = true;
    cancelAnimationFrame(this.frame);
    clearTimeout(this.pause);
    this.letGo();
    removeEventListener('scroll', this.onScroll);
    this.watchers.forEach((watcher) => watcher.disconnect());
  }
  private readonly wake = () => {
    if (this.frame || !this.coming || !this.visible || this.closed) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  };
  private readonly tick = (now: number) => {
    this.frame = 0;
    const waiting = REST - (performance.now() - this.scrolled);
    if (waiting > 0 || !this.coming!.every(({ ready }) => ready())) {
      clearTimeout(this.pause);
      this.pause = window.setTimeout(this.wake, Math.max(waiting, 30));
      return;
    }
    const gap = now - this.last;
    this.last = now;
    const dt = clamp(gap / 1000, 0.001, 0.034);
    const { turn } = this;
    const turning = turn.step(dt);
    // Under a finger the frames start again with each move.
    const moving = this.f < 1 || turning || this.gathered === 0;
    if (moving) {
      /* A slow computer gets fewer pixels while things move. The still picture stays sharp. */
      this.slow = gap > 24 && this.strain.behind ? this.slow + 1 : Math.max(0, this.slow - 1);
      if (this.slow > 5 && this.scale > 0.4) {
        this.scale *= 0.75;
        this.slow = 0;
      }
      this.f = this.still ? 1 : Math.min(1, this.f + dt / 1.35);
      this.gathered = 0;
    }
    if (this.f >= 1 && this.next !== null) {
      const { next } = this;
      this.next = null;
      this.show(next);
    }
    this.draw(moving ? this.scale : 1);
    if (moving) this.strain.measure();
    if ((moving || this.gathered < FRAMES) && !this.frame) {
      if (this.visible && !this.closed) this.frame = requestAnimationFrame(this.tick);
    }
  };
  private start() {
    const { gl } = this;
    gl.bindVertexArray(gl.createVertexArray());
    this.prepare();
    [this.trace, this.show_] = this.coming!.map(({ finish }) => finish()) as [Program, Program];
    // From here on the canvas has its own picture.
    this.canvas.style.backgroundImage = 'none';
    this.film = gl.createFramebuffer();
  }
  private draw(scale: number) {
    const { gl, canvas } = this;
    const dpr = Math.min(devicePixelRatio || 1, 2) * scale;
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (!w || !h) return;
    if (!this.trace) this.start();
    if (canvas.width !== w || canvas.height !== h || !this.picture) {
      canvas.width = w;
      canvas.height = h;
      if (this.picture) gl.deleteTexture(this.picture);
      this.picture = dataTexture(gl, w, h, null, true);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.film!);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.picture, 0);
      this.gathered = 0;
    }
    gl.viewport(0, 0, w, h);
    const p = this.trace!;
    const [x, y] = spread(this.gathered);
    const [lx, ly] = spread(this.gathered + 7);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.film!);
    p.use();
    gl.uniform1i(p.at('from'), this.from);
    gl.uniform1i(p.at('to'), this.to);
    gl.uniform1f(p.at('f'), this.f);
    gl.uniform1f(p.at('aspect'), w / h);
    gl.uniform2f(p.at('size'), w, h);
    gl.uniform2f(p.at('turn'), this.turn.x, UP);
    gl.uniform2f(p.at('shift'), this.gathered ? x * 1.3 : 0, this.gathered ? y * 1.3 : 0);
    gl.uniform3f(p.at('lamp'), -0.62 + lx * 0.34, 1.05, 0.62 + ly * 0.34);
    /* Each new frame counts for its share of the average. */
    gl.enable(gl.BLEND);
    gl.blendColor(0, 0, 0, 1 / (this.gathered + 1));
    gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.BLEND);
    this.gathered++;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.show_!.use();
    bind(gl, this.show_!, { picture: this.picture! });
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  /** For screenshots. */
  still_(index: number, from = index, f = 1, frames = 12) {
    this.visible = false;
    cancelAnimationFrame(this.frame);
    Object.assign(this, { from, to: index, f, gathered: 0 });
    for (let i = 0; i < frames; i++) this.draw(1);
    this.closed = true;
  }
}
