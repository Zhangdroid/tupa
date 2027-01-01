/*
 * The house on the first screen of the docs: a small stone building with a lit room for each group of
 * pages, as a distance field like the things in things.ts. models/render.mjs draws its still picture
 * with this, and turntable.ts draws it while someone turns it or points at a room.
 *
 * Rooms: 0 the way in, 1 a suitcase, 2 the assistant, 3 the server, 4 a workbench. `lamps` says how bright each is.
 */
export const HOUSE = `in vec2 at; out vec4 o; uniform float aspect, zoom; uniform float lamps[5]; uniform vec2 turn, size, shift; uniform vec3 lamp;
const vec3 GOLD=vec3(1.,.42,.11), CREAM=vec3(1.,.86,.60), GREEN=vec3(.028,.058,.051), BRASS=vec3(.62,.40,.17), LEATHER=vec3(.36,.165,.066), PALE=vec3(.56,.53,.47);
const float FRONT=.56, DEEP=.80, BASE=-.98, UP=.055, R=.335, SPRING=.40, STONE=.075;
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float soft(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float box(vec3 p, vec3 b, float r){ vec3 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r; }
float box2(vec2 p, vec2 b, float r){ vec2 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
float arch(vec2 p, float r, float spring){ return p.y<spring ? max(abs(p.x)-r,-p.y) : length(vec2(p.x,p.y-spring))-r; }
float join(float a, float b, float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*h*k/6.; }
float cut(float a, float b, float k){ return -join(-a,b,k); }
float stick(vec3 p, vec3 a, vec3 b, float r){ vec3 q=p-a, d=b-a; return length(q-d*clamp(dot(q,d)/dot(d,d),0.,1.))-r; }
vec2 spin(vec2 p, float a){ float c=cos(a), s=sin(a); return vec2(c*p.x+s*p.y,-s*p.x+c*p.y); }

/* The nearest room: its middle and floor, and its number */
vec3 room(vec3 p){
  if(p.y>UP-.02) return p.x<0.?vec3(-.50,UP+.05,3.):vec3(.50,UP+.05,4.);
  return abs(p.x)<.49?vec3(0.,BASE+.10,0.):p.x<0.?vec3(-.98,BASE+.10,1.):vec3(.98,BASE+.10,2.);
}
/* Two feet, two shoulders and the stone between them, as in the icon of the arch */
float blocks(vec3 u){
  vec2 v=vec2(abs(u.x),u.y-.135); float a=atan(v.x,v.y), ring=abs(length(v)-.142)-.056;
  float d=box2(v-vec2(.142,-.068),vec2(.056,.062),.008); float side=max(ring,max(-v.y-.002,.44*length(v)*.9-length(v)*a)); d=min(d,side);
  vec2 w=vec2(v.x,v.y-STONE); float top=max(abs(length(w)-.148)-.060,length(w)*(atan(w.x,w.y)-.34)); d=min(d,top);
  vec2 k=vec2(d+.006,abs(u.z)-.056); return length(max(k,0.))+min(max(k.x,k.y),0.)-.006;
}
/* The key to it, as tall as the door */
float key(vec3 q){
  q-=vec3(.125,.0,-.24); q.xz=spin(q.xz,.25); q.xy=spin(q.xy,.10); vec2 u=q.xy-vec2(0.,.375); float d=length(u)-.098; d=max(d,-arch(u+vec2(0.,.045),.034,.045));
  d=min(d,box2(q.xy-vec2(0.,.155),vec2(.021,.150),.010)); d=min(d,box2(q.xy-vec2(.045,.030),vec2(.045,.018),.008)); d=min(d,box2(q.xy-vec2(.038,.095),vec2(.038,.018),.008));
  vec2 w=vec2(d+.012,abs(q.z)-.010); return length(max(w,0.))+min(max(w.x,w.y),0.)-.012;
}
/* What stands in a room. q starts at the middle of its floor. */
float thing(vec3 q, float n){
  if(n<.5){ /* the lit door of Tupa, half open */
    q.x+=.085;
    float d=max(abs(arch(q.xy,.195,.29))-.024,abs(q.z+.74)-.06)-.006;
    vec3 u=q-vec3(-.190,0.,-.66); u.xz=spin(u.xz,-1.25); u.x-=.180; d=min(d,max(arch(u.xy,.176,.29),abs(u.z)-.012)-.005);
    d=min(d,length(u-vec3(.120,.26,.025))-.017); return min(d,key(q-vec3(.085,0.,0.)));
  }
  if(n<1.5){ /* a suitcase, leaning on nothing */
    q-=vec3(-.045,.0,-.31); q.xz=spin(q.xz,.42); vec3 u=q-vec3(0.,.195,0.); float b=box(u,vec3(.245,.165,.085),.040), d=cut(b,max(abs(u.z+.02)-.003,-b-.008),.004);
    d=min(d,max(b-.008,abs(abs(u.x)-.135)-.022)); vec2 v=u.xy-vec2(0.,.165); d=min(d,max(length(vec2(abs(box2(v,vec2(.066,.055),.032)),max(abs(u.z)-.006,0.)))-.011,-v.y));
    vec3 g=vec3(abs(u.x)-.135,u.y-.055,u.z-.094); d=min(d,max(abs(box2(g.xy,vec2(.028,.020),.008))-.004,abs(g.z)-.006)-.002);
    vec3 s=vec3(abs(u.x)-.17,u.y+.18,abs(u.z)-.05); return min(d,length(s)-.017);
  }
  if(n<2.5){ /* the assistant: a head with two windows */
    q-=vec3(-.035,.0,-.30); q.xz=spin(q.xz,.16); vec3 u=q-vec3(0.,.075,0.); float prof=max(arch(u.xy,.205,.185),-u.y); vec2 w=vec2(prof+.050,abs(u.z)-.135+.050); float d=length(max(w,0.))+min(max(w.x,w.y),0.)-.050;
    vec2 e=vec2(abs(u.x)-.080,u.y-.125); d=cut(d,max(arch(e,.043,.062),-u.z+.100),.008);
    return min(d,box(q-vec3(0.,.036,0.),vec3(.120,.036,.090),.020));
  }
  if(n<3.5){ /* the server, as everywhere */
    q-=vec3(-.04,.0,-.33); q.xz=spin(q.xz,.30); vec3 u=q-vec3(0.,.225,0.); float d=box(u,vec3(.225,.20,.17),.030);
    vec2 v=vec2(abs(u.x)-.163,u.y); float k=clamp(floor(v.y/.022+.5),-4.,3.); d=cut(d,max(box2(v-vec2(0.,k*.022),vec2(.033,.0045),.004),-u.z+.155),.003);
    d=cut(d,max(arch(u.xy-vec2(0.,-.165),.070,.15),-u.z+.09),.008); vec3 g=vec3(abs(u.x)-.17,u.y+.212,abs(u.z)-.12); return min(d,max(length(g.xz)-.022,abs(g.y)-.014));
  }
  /* an arch of blocks, and above it a wooden stand that lets the last stone down */
  q-=vec3(.01,.0,-.33); q.xz=spin(q.xz,-.14); float d=blocks(q); vec3 c=vec3(abs(q.x),q.y,abs(q.z));
  d=min(d,stick(c,vec3(.262,.012,.115),vec3(.012,.640,.0),.0165)); d=min(d,length(vec2(length(q.xy-vec2(0.,.592))-.024,q.z))-.013);
  d=min(d,stick(q,vec3(0.,.40,0.),vec3(0.,.575,0.),.0055)); vec3 b=q-vec3(.185,.0,.20); b.xz=spin(b.xz,.5); return min(d,box(b-vec3(0.,.040,0.),vec3(.050,.040,.046),.007));
}
/* Low walls, trees in pots and the steps */
float extras(vec3 p){
  float d=1e3;
  vec3 s=p-vec3(0.,BASE,FRONT); d=min(d,box(s-vec3(0.,.0,.10),vec3(.47,.10,.10),.012)); d=min(d,box(s-vec3(0.,.0,.22),vec3(.54,.050,.13),.012));
  vec3 t=vec3(abs(p.x)-1.26,p.y-UP-.05,p.z-.20); float pot=max(length(t.xz)-.085-.05*t.y,abs(t.y-.085)-.085)-.008;
  d=min(d,pot); if(length(t-vec3(0.,.33,0.))<.5){ float leaf=length((t-vec3(0.,.42,0.))*vec3(1.,.72,1.))-.170; leaf+=.006*sin(t.x*74.)*sin(t.y*70.+1.)*sin(t.z*72.+2.); d=min(d,min(leaf*.72,stick(t,vec3(0.,.1,0.),vec3(0.,.3,0.),.014))); } else d=min(d,length(t-vec3(0.,.42,0.))-.24);
  return d;
}
/* The mark of Tupa on the roof. Its light never goes out. */
float lantern(vec3 p){ vec3 q=p-vec3(0.,1.14,0.); float d=max(arch(q.xy,.185,.17),abs(q.z)-.16)-.012; d=cut(d,max(arch(q.xy-vec2(0.,.012),.115,.17),-q.z+.02),.010); return min(d,box(q-vec3(0.,.018,0.),vec3(.25,.024,.215),.008)); }
float walls(vec3 p){
  float low=box(p-vec3(0.,(BASE+UP)*.5,0.),vec3(1.46,(UP-BASE)*.5,FRONT),.012), high=box(p-vec3(0.,.55,0.),vec3(.99,.50,FRONT),.012);
  return min(low,high);
}
float ledges(vec3 p){
  float d=box(p-vec3(0.,UP+.012,0.),vec3(1.505,.034,FRONT+.045),.010); d=min(d,box(p-vec3(0.,1.065,0.),vec3(1.035,.036,FRONT+.045),.010)); d=min(d,box(p-vec3(0.,BASE+.045,0.),vec3(1.50,.052,FRONT+.04),.010));
  /* a crown of small stones on the roof */
  return min(d,box(p-vec3(0.,1.12,0.),vec3(.90,.030,FRONT-.08),.010));
}
float map(vec3 p){
  float d=min(walls(p),ledges(p)); vec3 r=room(p); vec3 q=p-vec3(r.xy,FRONT); float a=arch(q.xy,R,SPRING);
  float frame=max(abs(a-.036)-.032,abs(q.z)-.030)-.005; frame=max(frame,-q.y-.02); d=min(d,frame);
  d=cut(d,max(a,-q.z-DEEP),.010);
  if(a<.04&&q.z<.06) d=min(d,thing(q,r.z)*.92);
  return min(d,min(extras(p),lantern(p)));
}
/* Joints between the stones, as height: 0 in a joint, 1 on a stone */
vec3 stones(vec3 p, vec3 n){
  vec2 u=abs(n.x)>.6?p.zy:p.xy; if(abs(n.y)>.6) u=p.xz; vec3 r=room(p); vec2 q=p.xy-r.xy; float a=arch(q,R,SPRING);
  float h=.1725; float row=floor((u.y-BASE)/h); vec2 g=vec2(u.x/.36+mod(row,2.)*.5+hash(vec2(row,7.))*.2,(u.y-BASE)/h); vec2 f=(abs(fract(g)-.5)-.5)*vec2(.36,h); float e=-max(f.x,f.y); return vec3(smoothstep(.002,.010,e),hash(floor(g)+vec2(3.,row)),0.);
}
struct Paint { vec3 color, shine; float gloss; };
vec3 grain(vec3 c, vec3 p){ return c*(.90+.20*soft(p.xy*38.+p.z*31.)); }
Paint paint(vec3 p, inout vec3 n){
  vec3 r=room(p), q=p-vec3(r.xy,FRONT); float a=arch(q.xy,R,SPRING); float on=lamps[int(r.z+.5)];
  Paint m=Paint(vec3(0.),vec3(0.),.25);
  if(extras(p)<.003){
    vec3 t=vec3(abs(p.x)-1.26,p.y-UP-.05,p.z-.20); if(p.y<BASE+.2) return Paint(grain(PALE*.80,p),vec3(0.),.1);
    if(t.y>.19) return Paint(t.y<.27&&length(t.xz)<.03?LEATHER*.5:vec3(.040,.085,.048)*(.6+.8*soft(t.xy*30.+t.z*22.)),vec3(0.),.05);
    return Paint(LEATHER*1.2,vec3(0.),.2);
  }
  if(lantern(p)<.003){ vec3 u=p-vec3(0.,1.14,0.); float d=arch(u.xy-vec2(0.,.012),.115,.17); m=Paint(grain(u.y<.045?PALE*.84:GREEN*1.5,p),vec3(0.),.2); if(d<.004&&u.y>.040&&u.z<.17){ m.color*=.4; m.shine=u.z<.025?mix(CREAM*2.1,GOLD*1.5,smoothstep(-.01,.012,arch(u.xy-vec2(0.,.012),.066,.10))):GOLD*.9; } return m; }
  bool in_=p.y<1.08&&a<.012&&q.z<.012&&q.z>-DEEP-.012;
  if(in_){
    float t=thing(q,r.z);
    if(t<.004){
      float glow=exp(-length(q-vec3(0.,.62,-.40))*1.6);
      if(r.z<.5){ m=Paint(abs(q.z+.74)<.07&&arch(q.xy+vec2(.085,0.),.165,.29)>.0?grain(PALE,p):LEATHER*1.25,vec3(0.),.2); if(key(q)<.004) m=Paint(BRASS*1.15,vec3(0.),.9); }
      else if(r.z<1.5){ vec3 u=q-vec3(-.045,.195,-.31); u.xz=spin(u.xz,.42); m=Paint(GREEN*1.5,vec3(0.),.35); float b=box(u,vec3(.245,.165,.085),.040); if(b>.0045||length(vec2(abs(u.x)-.245,abs(u.y)-.165))<.075) m=Paint(LEATHER*1.35,vec3(0.),.35); if(u.y>.168||(u.z>.094&&abs(abs(u.x)-.135)<.04&&abs(u.y-.055)<.03)) m=Paint(BRASS,vec3(0.),.9); }
      else if(r.z<2.5){ vec3 u=q-vec3(-.035,.075,-.30); u.xz=spin(u.xz,.16); m=Paint(PALE*mix(1.,.62,smoothstep(.26,.39,u.y)),vec3(0.),.3); vec2 e=vec2(abs(u.x)-.080,u.y-.125); if(arch(e,.043,.062)<.004&&u.z>.09){ m.color*=.3; m.shine=mix(GOLD*1.2,CREAM*2.0,smoothstep(.10,-.01,e.y))*(.25+.75*on); } else if(u.y<.001) m=Paint(BRASS,vec3(0.),.9); }
      else if(r.z<3.5){ vec3 u=q-vec3(-.04,.225,-.33); u.xz=spin(u.xz,.30); m=Paint(GREEN*1.45,vec3(0.),.4); vec2 e=u.xy-vec2(0.,-.165); if(arch(e,.070,.15)<.004&&u.z>.08){ m.color*=.5; m.shine=mix(CREAM*1.9,GOLD*.8,smoothstep(-.01,.010,arch(e,.036,.07)))*(.25+.75*on); } if(u.z>.165){ vec2 v=vec2(abs(u.x)-.052,u.y-.155), w=vec2(abs(u.x)-.163,u.y-.155); m.shine+=vec3(1.,.60,.24)*1.6*smoothstep(.0065,.0045,min(length(v),length(w)))*(.3+.7*on); } }
      else { vec3 u=q-vec3(.01,.0,-.33); u.xz=spin(u.xz,-.14); bool gold=length(vec2(u.x,u.y-.345))<.09&&u.y>.27&&u.y<.425&&abs(u.x)<.085&&atan(abs(u.x),u.y-.135-STONE)<.37; m=Paint(blocks(u)<.004?gold?vec3(.80,.40,.085):grain(PALE*1.08,p):u.x>.11&&u.z>.13&&u.y<.09?LEATHER*1.7:LEATHER*1.25*(.8+.4*soft(vec2(u.x*70.,u.y*9.))),vec3(0.),.2); if(gold) m.shine=GOLD*.25*on; }
      return m;
    }
    /* plaster walls, a stone floor */
    m=Paint(vec3(.30,.225,.150)*(.92+.16*soft(vec2(p.x-p.z,p.y)*42.)),vec3(0.),0.);
    if(q.y<.012){ vec2 g=abs(fract(vec2(q.x/.168+.5,q.z/.168))-.5); m.color=vec3(.26,.205,.145)*mix(.45,1.,smoothstep(.5,.47,max(g.x,g.y))); m.gloss=.15; if(r.z<.5){ float d=box2(vec2(q.x+.04,q.z+.33),vec2(.17,.22),.03); m.color=mix(m.color,mix(GREEN*2.6,vec3(.50,.30,.10),smoothstep(.012,.009,abs(d+.028))),smoothstep(.002,-.002,d)); } }
    if(r.z<.5&&q.z<-DEEP+.02){ float d=arch(q.xy+vec2(.085,0.),.173,.29); if(d<0.) m.shine=mix(mix(CREAM*1.25,GOLD*1.25,smoothstep(.0,.46,q.y)),GOLD*.9,smoothstep(-.10,.0,d))*(.25+.75*on); }
    return m;
  }
  if(ledges(p)<.003||(a<.076&&q.z>.004)){
    m=Paint(grain(PALE*.84,p),vec3(0.),.12);
    if(a<.076&&q.z>.004&&q.y>SPRING){ float k=atan(q.y-SPRING,q.x)/.3491; float e=(.5-abs(fract(k)-.5))*.3491*R; m.color*=mix(.45,1.,smoothstep(.001,.006,e))*(.88+.2*hash(vec2(floor(k),r.z))); }
    else if(a<.076&&q.z>.004){ float e=abs(fract(q.y/.133)-.5); m.color*=mix(1.,.45,smoothstep(.47,.495,e))*(.9+.16*hash(vec2(floor(q.y/.133),r.z+sign(q.x)))); }
    return m;
  }
  vec3 s=stones(p,n); vec2 e=vec2(.003,0.); vec3 t1=abs(n.x)>.6?vec3(0.,0.,1.):vec3(1.,0.,0.), t2=abs(n.y)>.6?vec3(0.,0.,1.):vec3(0.,1.,0.);
  float gx=stones(p+t1*e.x,n).x-stones(p-t1*e.x,n).x, gy=stones(p+t2*e.x,n).x-stones(p-t2*e.x,n).x; n=normalize(n-(t1*gx+t2*gy)*.45);
  m=Paint(grain(GREEN*1.32,p)*(.74+.52*s.y)*mix(.42,1.,s.x),vec3(0.),.18); return m;
}
vec3 normal(vec3 p){ vec2 e=vec2(1.,-1.)*.0009; return normalize(e.xyy*map(p+e.xyy)+e.yyx*map(p+e.yyx)+e.yxy*map(p+e.yxy)+e.xxx*map(p+e.xxx)); }
float shadow(vec3 p, vec3 l, float soft_){ float t=.012, s=1.; for(int i=0;i<34;i++){ float h=map(p+l*t); s=min(s,.5+.5*h/(soft_*t)); if(s<=0.||t>3.2) break; t+=clamp(h,.012,.22); } s=max(s,0.); return s*s*(3.-2.*s); }
/* The same towards a lamp, no farther than it is */
float near_(vec3 p, vec3 l, float reach){ float t=.015, s=1.; for(int i=0;i<18;i++){ float h=map(p+l*t); s=min(s,.5+.5*h/(.16*t)); if(s<=0.||t>reach) break; t+=clamp(h,.015,.16); } s=max(s,0.); return s*s*(3.-2.*s); }
float open(vec3 p, vec3 n, float reach){ float a=0., w=1.; for(int i=1;i<=5;i++){ float h=reach*float(i)/5.; a+=(h-map(p+n*h))*w; w*=.72; } return clamp(1.-a*1.15/reach*.42,0.,1.); }
/* What falls out of the rooms: on a ledge or the ground in front of them */
vec3 spill(vec3 p, vec3 n){
  vec3 sum=vec3(0.); for(int i=0;i<5;i++){ vec2 c=i==0?vec2(0.,BASE+.1):i==1?vec2(-.98,BASE+.1):i==2?vec2(.98,BASE+.1):i==3?vec2(-.50,UP+.05):vec2(.50,UP+.05);
    vec3 d=vec3(c.x,c.y+.34,FRONT-.12)-p; float k=length(d); if(p.z<FRONT-.02) continue; d/=k; sum+=lamps[i]*max(dot(n,d)*.7+.3,0.)*exp(-k*2.6)*smoothstep(-.02,.10,p.z-FRONT+.06); } return sum*GOLD*2.4+sum*CREAM*.35;
}
void main(){
  vec2 v=(at*size+shift)/size*2.-1.; float k=3.5*zoom*min(1.,aspect); vec3 ro=vec3(0.,0.,5.4), rd=normalize(vec3(v.x*aspect/k,v.y/k,-1.));
  ro.yz=spin(ro.yz,turn.y); rd.yz=spin(rd.yz,turn.y); ro.xz=spin(ro.xz,-turn.x); rd.xz=spin(rd.xz,-turn.x); ro.y+=.03;
  float floorAt=rd.y<0.?(BASE-ro.y)/rd.y:1e3, t=2.6, far=min(floorAt,8.2); bool hit=false;
  float b=dot(ro,rd), h=b*b-dot(ro,ro)+2.12*2.12; if(h>0.){ t=max(t,-b-sqrt(h)); far=min(far,-b+sqrt(h)); for(int i=0;i<140;i++){ float d=map(ro+rd*t); if(d<.0005*t){ hit=true; break; } t+=d*.93; if(t>far) break; } }
  vec3 l=normalize(lamp);
  if(hit){
    vec3 p=ro+rd*t, n=normal(p), g=n; Paint a=paint(p,n); bool metal=a.gloss>.85; vec3 r=room(p), q=p-vec3(r.xy,FRONT); float in_=p.y<1.08&&q.z>-DEEP-.02&&arch(q.xy,R,SPRING)<.02?smoothstep(.02,-.10,q.z):0.;
    float ao=open(p+g*.002,g,.20), sh=shadow(p+g*.004,l,.10), nl=max(dot(n,l),0.), sky=.5+.5*n.y; vec3 f=reflect(rd,n), half_=normalize(l-rd); float fr=pow(1.-max(dot(n,-rd),0.),5.);
    vec3 col=a.color*(metal?.5:1.)*(vec3(1.,.93,.82)*1.55*nl*sh*(1.-.55*in_)+mix(vec3(.34,.28,.21),vec3(.66,.70,.72),sky)*ao*.62*(1.-.88*in_)+vec3(.5,.42,.32)*max(-dot(n,l),0.)*.22*ao);
    if(in_>0.){ /* one lamp under the vault, and what the walls give back */
      float on=lamps[int(r.z+.5)]; vec3 d=vec3(0.,.60,-.30)-q; float s=length(d); d/=s; float lit=max(dot(n,d),0.)*near_(p+g*.006,d,s-.03)/(.10+s*s*2.2); vec3 warm=mix(GOLD,CREAM,.42);
      col+=a.color*warm*on*in_*(lit*1.75+.72*ao*(.6+.4*sky)); if(metal) col+=a.color*CREAM*on*.8*pow(max(dot(f,d),0.),12.);
    }
    col+=a.color*spill(p,n)*(1.-in_)*(.35+.65*ao);
    float window=smoothstep(.15,.75,f.y)*smoothstep(1.2,-.2,f.x); if(metal) col+=a.color*mix(vec3(.12,.10,.08),vec3(.85,.80,.70),smoothstep(-.3,.7,f.y))*ao*mix(1.,.45,in_); else col+=(vec3(.62,.64,.62)*window*.30*(.10+.9*fr)+vec3(1.,.92,.80)*pow(max(dot(n,half_),0.),60.)*.32*sh)*a.gloss*ao;
    col+=vec3(.72,.70,.64)*fr*.10*ao*(1.-in_); o=vec4(col+a.shine,1.); return;
  }
  if(floorAt>50.){ o=vec4(0.); return; }
  vec3 p=ro+rd*floorAt; p.y+=.003; float edge=smoothstep(2.5,1.25,length(p.xz*vec2(.86,1.05))); vec2 side=1.-abs(at*2.-1.); edge*=smoothstep(0.,.12,side.x)*smoothstep(0.,.08,side.y); if(edge<=0.){ o=vec4(0.); return; }
  float sh=shadow(p,l,.16), ao=open(p,vec3(0.,1.,0.),.42), away=length(max(abs(p.xz)-vec2(1.46,FRONT),0.)), dark=(1.-sh)*.34*exp(-away*away*7.)+(1.-ao)*.42, beam=0.;
  for(int i=0;i<3;i++){ float x=i==0?0.:i==1?-.98:.98, z=p.z-FRONT-(i==0?.30:.0), wide=.33*(.92+max(z,0.)*1.0); beam+=lamps[i]*(i==0?.95:.70)*smoothstep(-.06,.06,z)*exp(-max(z,0.)*3.4)*smoothstep(wide*1.4,wide*.4,abs(p.x-x)); }
  dark=clamp(dark*edge,0.,.8)*(1.-.75*min(beam,1.)); float warm=clamp(beam*.80*edge,0.,1.); o=vec4(vec3(.040,.040,.032)*dark+vec3(1.,.55,.20)*1.05*warm,dark+warm*(1.-dark));
}`;
