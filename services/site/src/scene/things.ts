/*
 * The small things of the house, as distance fields like the servers in host-stage.ts, with the same
 * stone, brass and lit door. models/render.mjs draws their still pictures with this, and turntable.ts
 * draws them while someone turns one.
 *
 * 0 a suitcase with a front door, 1 a phone with its cable pulled out, 2 an open padlock,
 * 3 a cabinet with four doors.
 *
 * `go` moves the phone's plug and the lock's bow, `lift` raises the suitcase and `swing` opens the
 * doors. `part` leaves out the ground (1) or everything but the ground (2).
 */
export const THINGS = `in vec2 at; out vec4 o; uniform int model; uniform int part; uniform float aspect, zoom, swing, go, lift; uniform vec2 turn, size, shift; uniform vec3 lamp; uniform sampler2D signs;
const vec3 GOLD=vec3(1.,.42,.11), CREAM=vec3(1.,.86,.60), GREEN=vec3(.028,.058,.051), BRASS=vec3(.62,.40,.17), LEATHER=vec3(.36,.165,.066), PALE=vec3(.56,.53,.47);
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float box(vec3 p, vec3 b, float r){ vec3 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r; }
float box2(vec2 p, vec2 b, float r){ vec2 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
float arch(vec2 p, float r, float spring){ return p.y<spring ? max(abs(p.x)-r,-p.y) : length(vec2(p.x,p.y-spring))-r; }
float join(float a, float b, float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*h*k/6.; }
float cut(float a, float b, float k){ return -join(-a,b,k); }
float stick(vec3 p, vec3 a, vec3 b, float r){ vec3 q=p-a, d=b-a; return length(q-d*clamp(dot(q,d)/dot(d,d),0.,1.))-r; }
vec2 spin(vec2 p, float a){ float c=cos(a), s=sin(a); return vec2(c*p.x+s*p.y,-s*p.x+c*p.y); }
float line(vec2 p, vec2 a, vec2 b){ vec2 q=p-a, d=b-a; return length(q-d*clamp(dot(q,d)/dot(d,d),0.,1.)); }

/* ---------- 0: the suitcase ---------- */
float strap(vec3 p){ return abs(abs(p.x)-.50)-.062; }
float caseBody(vec3 p){ float d=box(p-vec3(0.,-.07,0.),vec3(.88,.56,.29),.13); return d; }
float handle(vec3 p){ vec2 v=p.xy-vec2(0.,.50); float ring=abs(box2(v,vec2(.215,.165),.10)); return length(vec2(ring,max(abs(p.z)-.018,0.)))-.030; }
float suitcase(vec3 p){
  p.y-=lift;
  float b=caseBody(p), d=cut(b,max(abs(p.z+.075)-.006,-b-.014),.008);
  d=min(d,max(b-.016,strap(p)));
  vec2 corner=vec2(abs(p.x)-.88,abs(p.y+.07)-.56); d=min(d,max(b-.012,.20-length(corner)<0.?1.:length(corner)-.205));
  vec3 g=vec3(abs(p.x)-.60,p.y+.635,abs(p.z)-.16); d=min(d,stick(g,vec3(0.,-.01,0.),vec3(0.,.02,0.),.036));
  d=min(d,max(handle(p),.47-p.y)); vec3 h=vec3(abs(p.x)-.215,p.y-.495,p.z); d=min(d,box(h,vec3(.052,.026,.058),.014));
  vec3 u=vec3(abs(p.x)-.50,p.y-.16,p.z-.312); d=min(d,max(abs(box2(u.xy,vec2(.082,.062),.022))-.011,abs(u.z)-.014)-.004);
  vec3 q=p-vec3(0.,-.50,.29); float frame=max(arch(q.xy-vec2(0.,-.02),.235,.40),abs(q.z)-.022)-.006; d=min(d,frame);
  return cut(d,max(arch(q.xy,.185,.40),-q.z-.24),.012);
}
/* ---------- 1: the phone ---------- */
vec3 phoneAt(vec3 p){ p-=vec3(-.24,-.66,.02); p.xz=spin(p.xz,.10); p.zy=spin(p.zy,.20); return p-vec3(0.,.82,0.); }
/* How far the plug is out: 0 in the phone's stand, 1 at rest beside it */
float out_(){ return mix(-.13,.13,go); }
float cable(vec3 p){
  if(p.y>-.45) return p.y+.61; vec3 a=vec3(.60+out_(),-.622,.10), last=a; float d=9.;
  for(int i=1;i<=16;i++){ float t=float(i)/16., u=1.-t; vec3 next=u*u*u*a+3.*u*u*t*vec3(1.02+out_()*.6,-.655,.16)+3.*u*t*t*vec3(1.42,-.636,-.62)+t*t*t*vec3(.02,-.636,-.66); d=min(d,stick(p,last,next,.026)); last=next; } return d;
}
float plug(vec3 p){
  p-=vec3(.40+out_(),-.616,.10); float d=box(p-vec3(.0,0.,0.),vec3(.135,.062,.092),.035); d=min(d,box(p-vec3(-.15,0.,0.),vec3(.03,.075,.105),.02)); d=min(d,stick(p,vec3(.12,0.,0.),vec3(.21,-.012,0.),.036));
  vec3 q=vec3(p.x+.25,p.y,abs(p.z)-.048); return min(d,box(q,vec3(.085,.026,.0085),.006));
}
float phone(vec3 p){
  vec3 q=phoneAt(p); float d=box(q,vec3(.425,.86,.052),.045); vec2 v=q.xy; float body=max(box2(v,vec2(.425,.86),.115),abs(q.z)-.052); d=length(max(vec2(box2(v,vec2(.425,.86),.115)+.02,abs(q.z)-.032),0.))-.02+min(max(box2(v,vec2(.425,.86),.115)+.02,abs(q.z)-.032),0.);
  d=min(d,box(q-vec3(.428,.26,0.),vec3(.008,.10,.016),.006));
  vec3 s=p-vec3(-.24,-.625,-.04); s.xz=spin(s.xz,.10); float stand=cut(box(s,vec3(.34,.040,.26),.030),box(s-vec3(0.,.05,.085),vec3(.6,.05,.062),.01),.01); 
  vec3 back=s-vec3(0.,.16,-.17); back.zy=spin(back.zy,.20); stand=min(stand,box(back,vec3(.12,.24,.022),.02));
  return min(d,stand);
}
/* ---------- 2: the padlock ---------- */
const vec4 LOCK=vec4(-.47,.225,.135,.235);
vec3 bow(vec3 p){ p-=vec3(-.29,mix(.17,.36,smoothstep(0.,.55,go)),0.); p.xz=spin(p.xz,-.50*smoothstep(.40,1.,go)); return p; }
/* Locked, the light inside is low. */
float lamp_(){ return model==2?mix(.16,1.,smoothstep(.25,.85,go)):1.; }
float shackle(vec3 p){ vec3 q=bow(p); float d=min(stick(q,vec3(0.,-.5,0.),vec3(0.,.20,0.),.070),stick(q,vec3(.58,.02,0.),vec3(.58,.20,0.),.070)); if(q.y>.20) d=min(d,length(vec2(length(q.xy-vec2(.29,.20))-.29,q.z))-.070); return max(d,-.012-q.y+(q.x<.3?-1.:0.)); }
float padlock(vec3 p){
  vec3 b=p-vec3(0.,-.215,0.); float d=length(max(vec2(box2(b.xy,vec2(.60,.44),.17)+.05,abs(b.z)-.175),0.))-.05+min(max(box2(b.xy,vec2(.60,.44),.17)+.05,abs(b.z)-.175),0.);
  d=cut(d,max(abs(box2(b.xy,vec2(.525,.365),.115))-.004,-b.z+.215),.010);
  vec3 w=p-vec3(.29,.225,0.); d=cut(d,max(length(w.xz)-.088,-w.y-.08),.012); w=p-vec3(-.29,.228,0.); d=min(d,max(abs(length(w.xz)-.088)-.016,abs(w.y)-.022)-.004);
  vec3 q=p-vec3(0.,-.47,.225); d=min(d,max(arch(q.xy-vec2(0.,-.022),.178,.235),abs(q.z)-.016)-.006);
  d=cut(d,max(arch(q.xy,.135,.235),-q.z-.22),.012); return min(d,shackle(p));
}
/* ---------- 3: the cabinet ---------- */
const float FRONT=.33, HALF=.315, SPRING=.31, DEEP=.44;
/* The door whose surroundings are being drawn. The others stay shut, so that the page can put doors
   at different angles into one picture. -2: every door is shut, -1: all of them move. */
float own=-1.;
float angle(float id){ return own<-1.5||(own>-.5&&abs(own-id)>.5)?0.:swing; }
vec4 cell(vec3 p){ float up=step(.03,p.y), right=step(0.,p.x); return vec4(abs(p.x)-.445,p.y-mix(-.735,.165,up),right+2.*(1.-up),1.); }
/* The leaf of a door in its own space: x from the hinge, y from the foot, z out of the front */
vec3 leaf(vec3 p, vec4 k){ vec3 q=vec3(HALF-k.x,k.y,p.z-FRONT+.018); q.xz=spin(q.xz,angle(k.z)); return q; }
/* The sign on a door: the distance to the solid part of its icon */
float sign_(vec2 v, float id){ vec2 u=v/.29+.5; if(u.x<.01||u.x>.99||u.y<.01||u.y>.99) return .05; return texture(signs,vec2((u.x+id)/4.,1.-u.y)).r*.29; }
float thing(vec3 q, float id){
  q-=vec3(0.,0.,FRONT-.20);
  if(id<.5){ q.xz=spin(q.xz,.35); vec3 b=q-vec3(0.,.125,0.); float d=box(b,vec3(.155,.105,.055),.026); d=min(d,max(abs(box2(q.xy-vec2(0.,.235),vec2(.048,.036),.02))-.009,abs(q.z)-.011)); return min(d,max(box(b,vec3(.160,.110,.060),.028),abs(abs(q.x)-.092)-.013)); }
  if(id<1.5){ q.xz=spin(q.xz,-.30); q.zy=spin(q.zy,.16); return box(q-vec3(0.,.125,0.),vec3(.175,.115,.008),.007); }
  if(id<2.5){ q.xz=spin(q.xz,.28); q.zy=spin(q.zy,.16); vec3 b=q-vec3(0.,.15,0.); return cut(box(b,vec3(.135,.150,.014),.008),box(b-vec3(0.,0.,.02),vec3(.108,.122,.012),.003),.002); }
  q.xz=spin(q.xz,-.34); float curl=.10*(q.y-.02)*(q.y-.02)*4.; return (box(q-vec3(0.,.155,-curl),vec3(.088,.155,.0045),.004))*.8;
}
float cabinet(vec3 p){
  float d=box(p-vec3(0.,.05,0.),vec3(.94,1.,FRONT),.035); d=min(d,box(p-vec3(0.,1.05,.012),vec3(.985,.030,FRONT+.038),.014)); d=min(d,box(p-vec3(0.,-.955,.012),vec3(.985,.045,FRONT+.038),.014));
  vec4 k=cell(p); vec3 q=vec3(k.xy,p.z); d=min(d,max(arch(k.xy-vec2(0.,-.03),HALF+.045,SPRING+.03),abs(p.z-FRONT)-.018)-.005);
  d=cut(d,max(arch(k.xy,HALF,SPRING),-p.z+FRONT-DEEP),.006);
  d=min(d,box(vec3(k.x,k.y+.104,p.z-FRONT),vec3(.205,.056,.012),.008));
  vec3 l=leaf(p,k); vec2 f=vec2(l.x-HALF,l.y); float slab=max(arch(f-vec2(0.,.004),HALF-.006,SPRING),abs(l.z)-.017)-.003;
  float panel=arch(f-vec2(0.,.055),HALF-.062,SPRING-.045); slab=cut(slab,max(abs(panel)-.0035,-l.z+.011),.006); slab=cut(slab,max(sign_((f-vec2(0.,.315))*vec2(p.x>0.?-1.:1.,1.),k.z),-l.z+.0105),.003);
  vec3 n=l-vec3(HALF*2.-.066,.225,.048); slab=min(slab,min(length(n)-.024,stick(l,vec3(HALF*2.-.066,.225,.0),vec3(HALF*2.-.066,.225,.045),.010)));
  d=min(d,slab); if(swing>.02) d=min(d,thing(vec3(p.x>0.?k.x:-k.x,k.y,p.z),k.z)); return d*.9;
}
float map(vec3 p){ return model==0?suitcase(p):model==1?min(phone(p),min(cable(p),plug(p))):model==2?padlock(p):cabinet(p); }
float foot(){ return model==0?-.656:model==1?-.662:model==2?-.655:-1.; }

struct Paint { vec3 color, shine; float gloss; };
vec3 lit(vec2 q, float r, float spring, float width){ float d=arch(q,r*.50,spring*.46); return mix(GOLD*(.20+1.5*exp(-max(d,0.)/r*3.6)),mix(CREAM,vec3(1.,.66,.28),smoothstep(0.,r*2.,q.y)*.55)*1.9,smoothstep(width,-width,d)); }
/* k: foot, front, half width, height of the straight part */
Paint inside(vec3 p, vec3 n, vec4 k, float deep, Paint m){
  vec3 q=p-vec3(0.,k.x,k.y); if(arch(q.xy,k.z,k.w)>.006||q.z<-deep-.02||q.z>.012) return m;
  float back=(q.z+deep)/deep; m.gloss=0.; m.color*=.5; if(n.z>.7&&back<.1) m.shine=lit(q.xy,k.z,k.w,.002); else m.shine=GOLD*(.05+1.15*exp(-back*2.7))*(q.y<.03?1.5:1.); m.shine*=lamp_(); return m;
}
vec3 grain(vec3 c, vec3 p){ return c*(.94+.12*hash(floor(p.xy*420.)+floor(p.z*420.))); }
Paint paint(vec3 p, vec3 n){
  if(model==0){
    p.y-=lift; Paint m=Paint(GREEN*1.2,vec3(0.),.30); vec2 corner=vec2(abs(p.x)-.88,abs(p.y+.07)-.56); float b=caseBody(p);
    if(length(corner)<.207&&b>-.02) m=Paint(LEATHER,vec3(0.),.22);
    if(strap(p)<.002&&b>.0) { m=Paint(LEATHER,vec3(0.),.22); float s=abs(abs(abs(p.x)-.50)-.050); if(p.z>.2) m.color*=mix(.55,1.,smoothstep(.002,.005,s+.004*step(.5,fract(p.y/.034)))); }
    vec3 u=vec3(abs(p.x)-.50,p.y-.16,p.z-.312); if(abs(box2(u.xy,vec2(.082,.062),.022))<.016&&u.z>-.016) m=Paint(BRASS,vec3(0.),1.);
    if(p.y>.475) m=Paint(LEATHER*.9,vec3(0.),.25); vec3 h=vec3(abs(p.x)-.215,p.y-.495,p.z); if(box(h,vec3(.054,.028,.060),.014)<.002) m=Paint(BRASS,vec3(0.),1.);
    if(p.y<-.635) m=Paint(BRASS*.6,vec3(0.),.6); vec3 q=p-vec3(0.,-.50,.29); if(arch(q.xy-vec2(0.,-.02),.243,.40)<.0&&q.z>-.01&&arch(q.xy,.187,.40)>0.) m=Paint(PALE*.85,vec3(0.),.15);
    m.color=grain(m.color,p); return inside(p,n,vec4(-.50,.29,.185,.40),.24,m);
  }
  if(model==1){
    if(p.y<-.5&&cable(p)<.006) return Paint(PALE*.95,vec3(0.),.25); if(plug(p)<.004){ vec3 q=p-vec3(.40+out_(),-.616,.10); if(q.x<-.178) return Paint(BRASS,vec3(0.),1.); return Paint(PALE,vec3(0.),.3); }
    vec3 q=phoneAt(p); float rim=box2(q.xy,vec2(.425,.86),.115); if(rim>.03||abs(q.z)>.056) return Paint(grain(GREEN*1.2,p),vec3(0.),.25);
    Paint m=Paint(vec3(.30,.285,.25),vec3(0.),.7); if(q.z>.030&&n.z>.2&&rim<-.012){
      m=Paint(vec3(.008,.011,.010),vec3(0.),.9); float e=rim+.034; if(e<0.){
        vec2 w=q.xy-vec2(0.,-.60), b=vec2(w.x/.19+mod(floor(w.y/.085),2.)*.5,w.y/.085), g=(abs(fract(b)-.5)-.5)*vec2(.19,.085); float a=arch(w,.205,.44), near=length(vec2(w.x,(w.y-.28)*.8));
        vec3 wall=vec3(.020,.048,.042)*(.7+.6*hash(floor(b)))*mix(.35,1.,smoothstep(.001,.006,-max(g.x,g.y))); wall+=wall/vec3(.020,.048,.042)*vec3(.085,.066,.048)*mix(GOLD,CREAM,.30)*3.4*exp(-near*3.2); wall=mix(wall,vec3(.05,.105,.092)+GOLD*.05,smoothstep(.024,.020,a)); wall=mix(wall,vec3(.012,.022,.019)+GOLD*.10*exp(-abs(w.x)*5.)*smoothstep(-.22,0.,w.y),step(w.y,0.));
        m.shine=(1.-.45*exp(-pow((go-.42)/.11,2.)))*mix(wall,lit(w,.205,.44,.003),smoothstep(.002,-.002,a))*smoothstep(0.,-.006,e); m.color=vec3(0.); float cam=box2(q.xy-vec2(0.,.772),vec2(.085,.021),.021); m.shine*=smoothstep(-.002,.002,cam); }
    }
    return m;
  }
  if(model==2){
    if(shackle(p)<.003) return Paint(BRASS,vec3(0.),1.); Paint m=Paint(grain(GREEN*1.2,p),vec3(0.),.35); vec3 w=p-vec3(-.29,.228,0.); if(p.y>.21&&length(w.xz)<.115) m=Paint(BRASS,vec3(0.),1.);
    vec3 q=p-vec3(0.,-.47,.225); if(arch(q.xy-vec2(0.,-.022),.186,.235)<0.&&q.z>.003&&arch(q.xy,.137,.235)>0.) m=Paint(BRASS,vec3(0.),1.); return inside(p,n,LOCK,.22,m);
  }
  vec4 k=cell(p); Paint m=Paint(grain(GREEN*1.15,p),vec3(0.),.28); if(p.y>1.015||p.y<-.905) m=Paint(grain(PALE*.80,p),vec3(0.),.12);
  float a=arch(k.xy,HALF,SPRING), wide=smoothstep(0.,1.3,swing); vec3 l=leaf(p,k); vec2 f=vec2(l.x-HALF,l.y); bool onLeaf=arch(f-vec2(0.,.004),HALF,SPRING)<.004&&l.z>-.024&&l.z<.09;
  if(onLeaf){
    m=Paint(grain(GREEN*1.55,l),vec3(0.),.34); if(length(l-vec3(HALF*2.-.066,.225,.048))<.027) return Paint(BRASS,vec3(0.),1.);
    vec2 v=(f-vec2(0.,.315))*vec2(p.x>0.?-1.:1.,1.); if(l.z>.004&&l.z<.0175&&sign_(v,k.z)<.0012) m=Paint(BRASS*1.05,vec3(0.),.9);
    if(l.z<-.012) m.shine+=GOLD*.16*wide*exp(-l.x*2.2); return m;
  }
  if(a<.004&&p.z<FRONT+.004){
    vec3 q=vec3(p.x>0.?k.x:-k.x,k.y,p.z); float t=thing(q,k.z), back=(p.z-FRONT+DEEP)/DEEP;
    if(t<.003&&swing>.02){
      vec3 u=q-vec3(0.,0.,FRONT-.20); m=Paint(PALE*1.1,vec3(0.),.1);
      if(k.z<.5){ u.xz=spin(u.xz,.35); m=Paint(LEATHER*1.15,vec3(0.),.2); if(abs(abs(u.x)-.092)<.0135) m.color=LEATHER*.42; if(u.y>.232) m.color=BRASS*.7; }
      else if(k.z<1.5){ u.xz=spin(u.xz,-.30); u.zy=spin(u.zy,.16); vec2 e=vec2(abs(u.x),u.y-.125); float s=min(abs(e.y-(.105-(1.-e.x/.175)*.115)),e.y<0.?abs(e.y+.105-(1.-e.x/.175)*.085):1.); m.color=PALE*1.25*(1.-.42*smoothstep(.004,.001,s)); float w=length(vec2(e.x,e.y+.008))-.030; m.color=mix(m.color,vec3(.46,.15,.04),smoothstep(.001,-.001,w)); }
      else if(k.z<2.5){ u.xz=spin(u.xz,.28); u.zy=spin(u.zy,.16); vec2 e=u.xy-vec2(0.,.15); if(box2(e,vec2(.108,.122),.003)<0.){ vec3 sky=mix(vec3(.80,.36,.13),vec3(.13,.20,.30),smoothstep(-.06,.11,e.y)); sky=mix(sky,vec3(1.,.80,.45),smoothstep(.030,.027,length(e-vec2(.034,.018)))); float hill=-.030+.045*sin(e.x*22.+1.)-.02*cos(e.x*41.); sky=mix(sky,vec3(.030,.055,.060),smoothstep(.0015,-.0015,e.y-hill)); hill=-.066+.02*sin(e.x*30.+4.); m.color=mix(sky,vec3(.014,.030,.030),smoothstep(.0015,-.0015,e.y-hill)); } else m.color=BRASS*.55; }
      else { u.xz=spin(u.xz,-.34); float ink=1.; for(int i=0;i<5;i++) ink=min(ink,box2(vec2(u.x+(i==4?.0:.018),u.y-.262+float(i)*.040),vec2(i==4?.062:.044-.010*float(i%2),.0052),.004)); m.color=PALE*1.3*mix(.40,1.,smoothstep(0.,.0025,ink)); }
      m.shine=m.color*GOLD*(.55+.5*(1.-u.y))*wide; return m;
    }
    m.gloss=0.; m.color*=.5; if(n.z>.7&&back<.1){ float near=length(vec2(k.x,(k.y-.10)*.9)); m.shine=mix(GOLD*.55,CREAM*1.35,exp(-near*near*11.)); } else m.shine=GOLD*(.10+1.05*exp(-back*2.4))*(k.y<.03?1.4:1.); m.shine*=mix(.0,1.,smoothstep(0.,.5,swing));
  } else if((a<.05||box2(vec2(k.x,k.y+.104),vec2(.207,.058),.008)<0.)&&p.z>FRONT+.001) { m=Paint(grain(PALE*.72,p),vec3(0.),.12); m.shine=GOLD*.05*wide*exp(-max(a,0.)*30.); }
  return m;
}
vec3 normal(vec3 p){ vec2 e=vec2(1.,-1.)*.0008; return normalize(e.xyy*map(p+e.xyy)+e.yyx*map(p+e.yyx)+e.yxy*map(p+e.yxy)+e.xxx*map(p+e.xxx)); }
float fall(vec3 p, vec3 l, float soft){ float t=.012, s=1.; for(int i=0;i<36;i++){ float h=map(p+l*t); s=min(s,.5+.5*h/(soft*t)); if(s<=0.||t>2.8) break; t+=clamp(h,.010,.20); } s=max(s,0.); return s*s*(3.-2.*s); }
float shadow(vec3 p, vec3 l, float soft){
  if(model!=3) return fall(p,l,soft);
  /* What a door casts fades before the next door begins. */
  float mine=own, reach=mine<1.5?smoothstep(.035,.15,p.y):1.; reach*=smoothstep(0.,.10,mod(mine,2.)<.5?-p.x:p.x);
  float a=reach>0.?fall(p,l,soft):0., b=0.; if(reach<1.){ own=-2.; b=fall(p,l,soft); own=mine; } return mix(b,a,reach);
}
float open(vec3 p, vec3 n, float reach){ float a=0., w=1.; for(int i=1;i<=5;i++){ float h=reach*float(i)/5.; a+=(h-map(p+n*h))*w; w*=.72; } return clamp(1.-a*1.15/reach*.42,0.,1.); }
void main(){
  vec2 v=(at*size+shift)/size*2.-1.; float k=3.5*zoom*min(1.,aspect); vec3 ro=vec3(0.,0.,4.6), rd=normalize(vec3(v.x*aspect/k,v.y/k,-1.));
  ro.yz=spin(ro.yz,turn.y); rd.yz=spin(rd.yz,turn.y); ro.xz=spin(ro.xz,-turn.x); rd.xz=spin(rd.xz,-turn.x); ro.y+=.06;
  float floorAt=rd.y<0.?(foot()-ro.y)/rd.y:1e3, t=2.6, far=min(floorAt,6.8); bool hit=false;
  float b=dot(ro,rd), h=b*b-dot(ro,ro)+1.95*1.95; if(h>0.){ t=max(t,-b-sqrt(h)); far=min(far,-b+sqrt(h)); for(int i=0;i<150;i++){ float d=map(ro+rd*t); if(d<.0005*t){ hit=true; break; } t+=d*.92; if(t>far) break; } }
  vec3 l=normalize(lamp);
  if(hit){
    if(part==2){ hit=false; } else {
    vec3 p=ro+rd*t, n=normal(p); if(model==3) own=cell(p).z; Paint a=paint(p,n); bool metal=a.gloss>.85&&a.color.r>.3;
    float ao=open(p+n*.002,n,.22), sh=shadow(p+n*.004,l,.10), nl=max(dot(n,l),0.), sky=.5+.5*n.y; vec3 r=reflect(rd,n), half_=normalize(l-rd); float fr=pow(1.-max(dot(n,-rd),0.),5.);
    vec3 col=a.color*(metal?.45:1.)*(vec3(1.,.93,.82)*1.55*nl*sh+mix(vec3(.34,.28,.21),vec3(.66,.70,.72),sky)*ao*.62+vec3(.5,.42,.32)*max(-dot(n,l),0.)*.22*ao);
    float window=smoothstep(.15,.75,r.y)*smoothstep(1.2,-.2,r.x);
    if(metal){ vec3 room=mix(vec3(.20,.16,.12),vec3(.95,.93,.88),smoothstep(-.35,.75,r.y))*(.45+.55*smoothstep(1.,-.5,r.x)); col+=a.color*room*1.15*ao+vec3(1.,.9,.7)*a.color*pow(max(dot(n,half_),0.),44.)*1.6*sh; }
    else col+=(vec3(.62,.64,.62)*window*.30*(.10+.9*fr)+vec3(1.,.92,.80)*pow(max(dot(n,half_),0.),60.)*.32*sh)*a.gloss*ao;
    col+=vec3(.72,.70,.64)*fr*.16*ao; o=vec4(col+a.shine,1.); return; }
  }
  if(part==1){ o=vec4(0.); return; }
  if(floorAt>50.){ o=vec4(0.); return; }
  vec3 p=ro+rd*floorAt; p.y+=.003; if(model==3) own=p.x>0.?3.:2.; float edge=smoothstep(2.0,.8,length(p.xz*vec2(.86,1.05))); vec2 side=1.-abs(at*2.-1.); edge*=smoothstep(0.,.16,side.x)*smoothstep(0.,.08,side.y); if(edge<=0.){ o=vec4(0.); return; }
  float sh=shadow(p,l,.16); if(model==3) own=-2.; float ao=open(p,vec3(0.,1.,0.),.42), dark=(1.-sh)*.34+(1.-ao)*.42, beam=0.;
  vec4 d=model==0?vec4(0.,.29,.185,.9):model==2?vec4(0.,.225,.135,.8):vec4(-.24,.07,.24,.40); if(model<3){ float z=p.z-d.y, wide=d.z*(.92+max(z,0.)*1.15); beam=d.w*smoothstep(-.06,.05,z)*exp(-max(z,0.)*2.7)*smoothstep(wide*1.35,wide*.45,abs(p.x-d.x)); }
  beam*=lamp_()*(1.-2.2*lift); dark=clamp(dark*edge,0.,.8)*(1.-.75*min(beam,1.)); float warm=clamp(beam*.78*edge,0.,1.); o=vec4(vec3(.040,.040,.032)*dark+vec3(1.,.55,.20)*1.05*warm,dark+warm*(1.-dark));
}`;

/**
 * The signs on the doors of the cabinet as distances, side by side, so that they can be carved. It uses nothing
 * from outside, because models/render.mjs sends it into a browser as text.
 */
export const signField = (paths: string[], cell = 128) => {
  const field = new Float32Array(cell * cell * paths.length);
  const reach = 9;
  paths.forEach((path, n) => {
    const c = new OffscreenCanvas(cell, cell).getContext('2d')!;
    c.scale(cell / 24, cell / 24);
    c.fill(new Path2D(path));
    const ink = c.getImageData(0, 0, cell, cell).data;
    const isIn = (x: number, y: number) => ink[(y * cell + x) * 4 + 3]! > 127;
    for (let y = 0; y < cell; y++)
      for (let x = 0; x < cell; x++) {
        const own = isIn(x, y);
        let least = reach;
        for (let j = Math.max(0, y - reach); j <= Math.min(cell - 1, y + reach); j++)
          for (let i = Math.max(0, x - reach); i <= Math.min(cell - 1, x + reach); i++)
            if (isIn(i, j) !== own) least = Math.min(least, Math.hypot(i - x, j - y) - 0.5);
        field[y * cell * paths.length + n * cell + x] = ((own ? -1 : 1) * least) / cell;
      }
  });
  return field;
};
