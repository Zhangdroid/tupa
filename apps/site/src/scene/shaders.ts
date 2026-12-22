/*
 * The first screen is lit like a real place: one warm door at the end of a passage, a little cool
 * night light on the wall, and the visitor's lantern. Everything is computed in linear light and in
 * high range, so the glow comes from brightness and not from painted halos.
 */

/** Shared by every program: the camera, the timeline and the lights. */
const COMMON = `
uniform vec4 cam, lens; uniform float time, build, lamp, dim; uniform vec3 light;
const float WALL=.32, BACK=-1.7, PI=3.14159265;
vec3 seen(vec3 p){ float c=cos(cam.x), s=sin(cam.x); p=vec3(c*p.x+s*p.z, p.y-cam.w, -s*p.x+c*p.z); c=cos(cam.y); s=sin(cam.y); p=vec3(p.x, c*p.y-s*p.z, s*p.y+c*p.z); p.z-=cam.z; return p; }
vec4 project(vec3 e){ float n=.04, r=24.; return vec4(e.x*lens.x-lens.z*e.z, e.y*lens.y-lens.w*e.z, (-(r+n)*e.z-2.*r*n)/(r-n), -e.z); }
float eased(float x){ x=clamp(x,0.,1.); return x*x*x*(x*(x*6.-15.)+10.); }
float prog(float order, float lag){ return clamp((build-order*.60-lag*.23)/.17,0.,1.); }
vec3 flow(vec3 q){ return vec3(sin(q.y*2.7+q.z*1.9+time*.35), sin(q.z*2.3+q.x*3.1-time*.28), sin(q.x*2.9+q.y*2.1+time*.31)); }
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,s,-s,c); }
`;

export const NOISE = `
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float soft(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
`;

/** The same soft noise from a small tile, a fraction of the work. See `noiseTile` in gl.ts. */
export const GRAIN = `
uniform sampler2D grain;
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float soft(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return textureLod(grain,(i+f+.5)/256.,0.).r; }
`;

/** From linear light to the screen: bright parts roll off softly, then fine grain. */
export const OUTPUT = `
vec4 finish(vec3 c, vec2 at, float beat){
  vec3 over=max(c-.62,0.); c=min(c,.62)+.38*(1.-exp(-over/.38)); vec3 a=sqrt(c), b=sqrt(a); c=mix(c*12.92,.585122*a+.783140*b-.368263*sqrt(b),step(.0031308,c));
  vec2 g=floor(at); float n=hash(g+beat*17.)+hash(g+beat*17.+53.7)-1., l=dot(c,vec3(.3,.6,.1)); return vec4(c+n*(.012+.080*l*(1.-l)),1.);
}
`;

/** Light on a surface. `eye` is where the camera is. */
const LIGHT = `${GRAIN}
uniform vec3 eye; uniform vec2 screen, edge; uniform vec4 lens2;
const vec3 GOLD=vec3(1.,.47,.15), CREAM=vec3(1.,.80,.52), MOON=vec3(.50,.80,.84), STONE=vec3(.060,.108,.098);
/* Distance to the edge of the lit door. Negative inside. */
float door(vec2 p){ p.y+=.52; return p.y<0. ? max(abs(p.x)-.17,-.48-p.y) : length(p)-.17; }
vec3 night(){
  vec2 uv=gl_FragCoord.xy/screen, d=(uv*2.-1.-lens2.xy)*vec2(lens2.z,1.);
  vec3 c=mix(vec3(.0052,.0140,.0128),vec3(.0016,.0048,.0044),smoothstep(0.,1.,uv.y));
  c+=GOLD*exp(-dot(d,d)*1.5)*.020*lamp*(1.-.6*dim);
  return mix(c,mix(GOLD*1.1,CREAM*2.4,exp(-dot(d,d)*1.1)),lens2.w);
}
vec3 bump(vec2 p, float size, float amount){ float e=.6; p*=size; float a=soft(p), b=soft(p+vec2(e,0)), c=soft(p+vec2(0,e)); return vec3((a-b)*amount,(a-c)*amount,0.); }
vec3 lit(vec3 p, vec3 n, vec3 albedo, float gloss, float open){
  vec3 v=normalize(eye-p), sum=vec3(0.);
  /* Warm light brings out the warm side of the stone, or it would turn olive. */
  vec3 sand=dot(albedo,vec3(.36))*vec3(1.30,1.,.84);
  /* The door is a small bright rectangle that faces the visitor. */
  vec3 l=vec3(0.,-.70,BACK+.02)-p; float d2=dot(l,l), d=sqrt(d2); l/=d;
  float facing=max(0.,-l.z), hit=max(0.,dot(n,l)*.92+.08);
  sum+=sand*CREAM*GOLD*hit*facing/(d2+.05)*9.5*lamp;
  vec3 h=normalize(l+v); sum+=GOLD*pow(max(0.,dot(n,h)),mix(14.,70.,gloss))*facing/(d2+.12)*(.10+gloss)*.9*lamp;
  /* Light that bounces around in the passage and leaves with the floor */
  float deep=exp(-max(0.,p.z-BACK)*1.15); sum+=sand*GOLD*(deep*1.5+.20*exp(-max(0.,p.z-BACK)*.42))*open*lamp*(.65+.35*n.y);
  float spill=exp(-length((p.xy-vec2(0.,-1.02))*vec2(.95,1.35))*1.5); sum+=sand*GOLD*spill*3.0*lamp*max(0.,.55-.45*n.y+.25*n.z)*smoothstep(.2,.36,p.z);
  /* The night: strongest around the arch, then it fades with the wall */
  float pool=exp(-(p.x*p.x*.26+(p.y-.40)*(p.y-.40)*.50))*.66; vec3 m=normalize(vec3(-.52,.66,.62));
  sum+=albedo*MOON*(max(0.,dot(n,m))*1.05+.09)*pool*mix(.35,1.,smoothstep(-.1,.3,p.z));
  sum+=MOON*pow(max(0.,dot(n,normalize(m+v))),38.)*.018*pool;
  /* The lantern, held a little in front of the wall */
  vec3 t=vec3(light.xy,WALL+.34)-p; float t2=dot(t,t); t/=sqrt(t2);
  sum+=(albedo*max(0.,dot(n,t))*1.6+pow(max(0.,dot(n,normalize(t+v))),30.)*.05)*mix(GOLD,CREAM,.5)*light.z/(t2*7.+.42);
  return sum;
}
`;

const CARDS = `
uniform sampler2D bricks, atlas; uniform vec2 brick;
vec4 row(int i, int r){ return texelFetch(bricks, ivec2(i,r), 0); }
vec3 floating(int i, vec2 q){
  vec4 a=row(i,1), t=row(i,2); vec2 s=q*brick*abs(a.w); float ph=row(i,3).w*7.3;
  s=rot(t.z+.05*sin(time*.4+ph))*s; vec3 p=vec3(s,0.);
  float y=t.x+.18*sin(time*.33+ph*1.7), x=t.y+.12*sin(time*.29+ph);
  p.xz=rot(y)*p.xz; p.yz=rot(x)*p.yz;
  return a.xyz+p+.07*vec3(sin(time*.23+ph),cos(time*.27+ph*1.3),0.);
}
vec2 sheet(float memory, vec2 q, float margin){ return (vec2(mod(memory,4.),floor(memory/4.))+clamp(vec2(q.x+.5,.5-q.y),margin,1.-margin))/4.; }
`;

export const SCREEN_V = `out vec2 at; void main(){ at=vec2(gl_VertexID&1, gl_VertexID>>1)*2.; gl_Position=vec4(at*2.-1.,.9999,1.); }`;
export const SKY_F = `${COMMON}${LIGHT} in vec2 at; out vec4 o; void main(){ o=vec4(night(),1.); }`;

/* ---------- the wall ---------- */

export const BRICK_V = `${COMMON}${CARDS}
uniform vec2 edge; out vec2 q; out vec3 p; flat out vec4 info; flat out vec2 more;
void main(){
  int i=gl_InstanceID; q=vec2(gl_VertexID&1, gl_VertexID>>1)-.5; vec4 h=row(i,0), s=row(i,3);
  p=vec3(h.xy+q*brick,WALL); info=vec4(s.xyz,smoothstep(.60,1.,prog(row(i,2).w,.85))); more=vec2(row(i,5).x,s.y);
  gl_Position=project(seen(p)); if(info.w<=0.||h.x+brick.x<edge.x||h.x-brick.x>edge.y||h.y-brick.y>2.) gl_Position=vec4(2.,2.,2.,1.);
}`;
export const BRICK_F = `${COMMON}${LIGHT}${CARDS}
in vec2 q; in vec3 p; flat in vec4 info; flat in vec2 more; out vec4 o;
void main(){
  if(length(vec2(p.x,max(0.,p.y-.12)))<.72) discard;
  vec2 m=q*brick, half_=brick*.5-.0032, a=abs(m)-half_+.012; float d=length(max(a,0.))+min(max(a.x,a.y),0.)-.012, w=fwidth(m.x)+.0004;
  float body=smoothstep(w,-w,d), k=smoothstep(-.013,-.001,d); vec2 side=a.x>0.&&a.y>0.?normalize(a):a.x>a.y?vec2(1.,0.):vec2(0.,1.); side*=sign(m);
  float r1=hash(vec2(info.y*91.,info.y*37.)), r2=hash(vec2(info.y*17.,info.y*71.));
  vec3 n=vec3(side*k*1.15+(vec2(r1,r2)-.5)*.13,1.); n+=bump(p.xy,34.,.20)+bump(p.xy+7.,120.,.15); n=normalize(n);
  float cloud=soft(p.xy*2.3)*.6+soft(p.xy*8.)*.4, speck=soft(p.xy*210.);
  vec3 albedo=STONE*(.74+.52*info.y)*(.74+.5*cloud)*(.86+.28*speck); albedo=mix(albedo,albedo*vec3(1.25,1.02,.80),r1*r1*.6);
  float ring=length(vec2(p.x,max(0.,p.y-.12)))-.62, contact=1.-.62*exp(-max(ring-.13,0.)*13.);
  vec3 c=lit(p,n,albedo,.12*r2,0.)*contact;
  float r=info.z*(1.-smoothstep(0.,.2,more.x)); vec3 pic=texture(atlas,sheet(info.x,q*1.02,.004)).rgb;
  c=mix(c,pic*(.52+.40*light.z/(1.+dot(p.xy-light.xy,p.xy-light.xy)*9.))*mix(1.,.72,k),r);
  c=mix(STONE*.05,c,body);
  /* Where a brick has been taken out, the light behind the wall shows. */
  float hole=smoothstep(0.,.5,more.x), depth_=smoothstep(-.055,.0,d); c=mix(c,GOLD*mix(1.05,.10,depth_)*(.7+.3*(.5-q.y)),hole*body);
  float keep=smoothstep(edge.x,edge.x+1.5,p.x)*smoothstep(edge.y,edge.y-1.3,p.x)*smoothstep(2.0,.7,p.y);
  c*=1.-.72*dim*(1.-hole*.6);
  float made=smoothstep(0.,1.,info.w*1.5-.5*soft(q*vec2(9.,6.)+info.y*40.)); o=vec4(mix(night(),c,keep)*made,made);
}`;

/* ---------- the arch and the passage, one swept shape ---------- */

export const ARCH_V = `${COMMON} in vec3 pos, nor; in vec4 more; out vec3 p, n; out vec4 m;
void main(){ p=pos; n=nor; m=more; gl_Position=project(seen(pos)); }`;
export const ARCH_F = `${COMMON}${LIGHT} in vec3 p, n; in vec4 m; out vec4 o;
void main(){
  /* m: place along the arch in stones, place along the profile, shade in corners, part */
  vec3 f=normalize(n), albedo=STONE*1.35; float passage=step(1.5,m.w), id=floor(m.x), seam;
  float r1=hash(vec2(id*3.1+(p.x>0.?40.:0.),floor(m.w*7.)));
  if(passage>.5){ float course=floor((p.y+9.)/.11), at=(p.z+9.)/.24+mod(course,2.)*.5; vec2 g=abs(vec2(fract(at),fract((p.y+9.)/.11))-.5); seam=min((.5-g.x)*.24,(.5-g.y)*.11); r1=hash(vec2(floor(at),course)); }
  else { float at=abs(fract(m.x)-.5); seam=(.5-at)*.125; }
  float w=fwidth(seam)+.0006, line=smoothstep(.0012-w*.5,.0040+w,seam);
  albedo*=(.80+.40*r1)*(.78+.44*soft(p.xy*9.+p.z*5.))*(.88+.24*soft(p.xy*190.+p.z*170.));
  f=normalize(f+(vec3(hash(vec2(id,2.)),hash(vec2(id,5.)),.5)-.5)*.10*(1.-passage)+bump(p.xy+p.zz,40.,.16));
  vec3 c=lit(p,f,albedo,.18,smoothstep(.34,.05,p.z))*mix(.35,1.,line)*m.z;
  c*=1.-.70*dim*smoothstep(-.2,.34,p.z)-.35*dim;
  float order=mix((p.y+1.)/2.9,.25*smoothstep(BACK,WALL,p.z),p.z<0.?.7:.1), made=smoothstep(.62,1.,prog(order,.85)); made=smoothstep(0.,1.,made*1.5-.5*soft(p.xy*30.+p.z*21.));
  o=vec4(c*made,made);
}`;

export const END_V = `${COMMON} out vec2 p; void main(){ p=vec2(mix(-.47,.47,float(gl_VertexID&1)),mix(-1.,.6,float(gl_VertexID>>1))); gl_Position=project(seen(vec3(p,BACK))); }`;
export const END_F = `${COMMON}${GRAIN} in vec2 p; out vec4 o;
void main(){
  float top=p.y+.52, d=top<0.?abs(p.x)-.17:length(vec2(p.x,top))-.17, w=fwidth(d)+.0005, inside=smoothstep(w,-w,d);
  if(length(vec2(p.x,max(0.,p.y-.12)))>.464) discard;
  vec3 wall=vec3(1.,.36,.085)*(.72*exp(-max(d,0.)*5.4)+.035)*(.86+.28*soft(p*34.))*lamp;
  wall*=mix(.45,1.,smoothstep(.018-w,.018+w,d)); wall+=vec3(1.,.55,.2)*.9*smoothstep(.030+w,.020,d)*smoothstep(.016,.020,d)*lamp;
  vec3 beyond=mix(vec3(1.15,.62,.25)*1.5,vec3(2.3,1.72,1.02)*1.25,exp(-dot(p-vec2(0.,-.80),p-vec2(0.,-.80))*9.))*lamp;
  float made=smoothstep(.02,.22,build); vec3 c=mix(wall*made,beyond*mix(.7,1.,made),inside); c*=1.-.62*dim; float a=max(inside*smoothstep(0.,.3,lamp),made); o=vec4(c*mix(1.,a,inside),a);
}`;

/* ---------- the ground, polished enough to hold the door ---------- */

export const FLOOR_V = `${COMMON} out vec3 p; void main(){ vec2 g=vec2(mix(-5.,5.,float(gl_VertexID&1)),mix(BACK,3.9,float(gl_VertexID>>1))); p=vec3(g.x,-1.,g.y); gl_Position=project(seen(p)); }`;
export const FLOOR_F = `${COMMON}${LIGHT} in vec3 p; out vec4 o;
void main(){
  if(p.z<.30&&abs(p.x)>.47) discard;
  float rowNo=floor((p.z+9.)/.30); vec2 cell=vec2(p.x/.46+mod(rowNo,2.)*.5,(p.z+9.)/.30), g=abs(fract(cell)-.5); float r1=hash(floor(cell)), r2=hash(floor(cell)+31.);
  float seam=min((.5-g.x)*.46,(.5-g.y)*.30), w=max(fwidth(p.x),fwidth(p.z))*.7+.0006, line=smoothstep(0.,.005+w,seam);
  vec3 n=vec3((r1-.5)*.018,1.,(r2-.5)*.022)+bump(p.xz,46.,.030).xzy+bump(p.xz,13.,.020).xzy; n=normalize(n);
  vec3 albedo=STONE*1.1*(.75+.5*r1)*(.8+.4*soft(p.xz*21.)); vec3 c=lit(p,n,albedo,.3,smoothstep(.5,.0,p.z))*mix(.45,1.,line);
  /* The door, mirrored in the stone and blurred by its roughness */
  vec3 v=normalize(p-eye), r=reflect(v,n); float t=(BACK-p.z)/min(r.z,-.02); vec3 hit=p+r*t; float blur=.018+.085*t*(.7+.6*soft(p.xz*17.));
  float image=smoothstep(blur,-blur,door(hit.xy)), fres=.10+.90*pow(1.-max(0.,-v.y),4.); float shut=step(length(vec2(hit.x,max(0.,hit.y-.12))),.8);
  float halo=exp(-max(door(hit.xy),0.)*3.6)*.22; c+=mix(GOLD,CREAM,.55)*(image*1.7+halo*shut)*fres*lamp*mix(.35,1.,line)*(.75+.4*r2);
  /* Where the light of the door lies on the ground */
  float z=p.z-.32, wide=.46+max(z,0.)*.46, beam=smoothstep(wide*1.35,wide*.2,abs(p.x))*smoothstep(3.1,-.6,z)*smoothstep(-2.,.2,z); vec3 sand=dot(albedo,vec3(.36))*vec3(1.30,1.,.84); c*=mix(.62,1.,beam); c+=sand*GOLD*beam*beam*8.5*lamp*mix(.5,1.,line);
  float keep=smoothstep(3.3,.6,p.z)*smoothstep(edge.x,edge.x+1.8,p.x)*smoothstep(edge.y,edge.y-1.6,p.x); keep=max(keep,beam*.9*smoothstep(3.6,2.,p.z));
  c*=(1.-.55*dim)*(1.-.55*exp(-abs(p.z-.36)*16.)*step(.62,abs(p.x)));
  float made=smoothstep(.10,.55,build); o=vec4(mix(night(),c,keep)*made,made);
}`;

/* ---------- a memory: afloat, or opened in front of the wall ---------- */

export const CARD_V = `${COMMON}${CARDS}
uniform int which; uniform float opened, shadow, appear; out vec2 q; out vec3 at; flat out vec4 info; flat out vec2 size; out float depth;
void main(){
  int i=which; q=(vec2(gl_VertexID&1, gl_VertexID>>1)-.5)*mix(1.5,1.9,shadow); vec4 h=row(i,0), s=row(i,3), op=row(i,4), ex=row(i,5); vec3 p;
  if(opened<.5){ p=floating(i,q); size=brick*abs(row(i,1).w); info=vec4(s.x,0.,clamp(appear*2.4-s.w*.055,0.,1.),0.); }
  else { float t=eased(ex.x); vec3 up=op.xyz+vec3(rot(ex.y+.014*sin(time*.7+float(i)))*(q*brick*op.w),0.); up.y+=.010*sin(time*.9+float(i)*2.);
    p=mix(vec3(h.xy+q*brick,WALL+.03),up,t); p.z+=sin(t*PI)*.25; size=brick*mix(1.,op.w,t); info=vec4(s.x,t,smoothstep(0.,.12,ex.x),0.); if(shadow>.5) p+=vec3(.0,-.035,-.06)*t; }
  at=seen(p); depth=-at.z; gl_Position=project(at); if(info.z<=0.) gl_Position=vec4(2.,2.,2.,1.);
}`;
export const CARD_F = `${COMMON}${GRAIN}${CARDS}
uniform float opened, shadow, front; in vec2 q; in vec3 at; flat in vec4 info; flat in vec2 size; in float depth; out vec4 o;
void main(){
  vec2 m=q*size, a=abs(m)-size*.5+size.y*.075; float d=length(max(a,0.))+min(max(a.x,a.y),0.)-size.y*.075, w=length(vec2(dFdx(d),dFdy(d)))*.7;
  if(shadow>.5){ float s=smoothstep(.10,-.10,d); o=vec4(0.,0.,0.,s*s*.62*info.z); return; }
  /* Far cards are out of focus. */
  float far=opened>.5?0.:smoothstep(5.9,11.,depth), blur=far*.030; float body=smoothstep(w+blur,-w-blur,d); if(body<=0.) discard;
  vec3 pic=texture(atlas,sheet(info.x,q,.004+.035*far),far*3.4).rgb;
  vec3 n=normalize(cross(dFdx(at),dFdy(at))); float slope=.86+.16*n.z+.10*dot(n,normalize(vec3(-.5,.6,.5)));
  float sheen=exp(-pow((q.x*.8-q.y*.5+n.x*2.6+n.y*1.4-.1)*2.6,2.))*.045;
  vec3 c=pic*mix(slope*.92,1.,info.y*.6)+sheen*(1.-far); float rim=smoothstep(w*2.4,0.,abs(d+w*1.4))*(1.-far); c+=rim*mix(.02,.13,smoothstep(-.4,.5,q.y));
  c=mix(c,vec3(.0052,.0140,.0128),far*.80);
  /* The card comes apart from left to right, as its bricks take their grains. */
  float e=0., keep=1.; if(opened<.5&&front>0.){ float when=q.x+.5+.07*(soft(q*vec2(17.,11.)+info.x*9.)-.5)+.05*(soft(q*vec2(70.,44.)+info.x*5.)-.5)+.03*(hash(floor(q*size*1500.))-.5)-front*1.14+.07; keep=smoothstep(-.004,.012,when); e=exp(-max(when,0.)*26.)*keep; }
  c+=vec3(1.,.50,.16)*e*1.4; float alpha=body*keep*info.z; o=vec4(c*alpha,alpha);
}`;

/* ---------- grain ---------- */

/** A grain smaller than a pixel gets fainter instead of larger. That is what keeps it fine. */
const FINE = `
float fine(inout float size, float least){ float a=min(1.,size/least); size=max(size,least); return a*a; }
`;

export const POINT_V = `${COMMON}${CARDS}${FINE}
in uint which; uniform sampler2D home, look, source; uniform int cols, stride; uniform float unit; out vec4 col;
void main(){
  int id=int(which); ivec2 at=ivec2(id%cols,id/cols);
  vec4 h=texelFetch(home,at,0), l=texelFetch(look,at,0), f=texelFetch(source,at,0);
  float r=h.w; vec3 rand=fract(vec3(r*91.7,r*517.3,r*1733.1)); int i=int(f.x+.5);
  float local=f.y+.5; vec4 cut=row(i,5); vec2 q=vec2(cut.z+local*cut.w-.5,f.z);
  float raw=prog(row(i,2).w,.72*local+.28*rand.x), t=eased(raw), m=4.*t*(1.-t);
  if(raw<=0.||raw>=1.){ gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=1.; return; }
  vec3 a=floating(i,q), p=mix(a,h.xyz,t);
  /* Grains of one brick draw together into a ribbon on their way, and only a few stray. */
  vec3 axis=mix(floating(i,vec2(cut.z+.5*cut.w-.5,0.)),f.w>.5?vec3(row(i,0).xy,WALL):h.xyz,t); p=mix(p,axis,min(1.,m*1.15)*.86);
  float own=float(i)*2.399; vec3 bend=vec3(cos(own)*.5,sin(own*1.7)*.4+.25,.55+.3*sin(own*.6)); float stray=rand.y*rand.y*rand.y;
  p+=bend*m*(.36+.10*rand.x)+flow(axis*1.4+own*.3)*m*.10+flow(p*1.3+rand*3.)*m*.16*stray+(rand-.5)*m*(.012+.24*stray);
  float twist=raw*7.+own+rand.z*1.3, wide=m*(.006+.030*rand.x*rand.x); p.xy+=vec2(cos(twist),sin(twist))*wide;
  vec3 e=seen(p); gl_Position=project(e);
  float warm=smoothstep(.12,.7,t); vec3 card=textureLod(atlas,sheet(row(i,3).x,q,.01),1.5).rgb;
  vec3 gold=mix(vec3(1.,.42,.12),vec3(1.,.82,.55),rand.z*rand.z); vec3 c=mix(card*1.05,gold*(.42+1.7*step(.96,rand.x)),warm*.82);
  float size=(.0020+.0042*pow(rand.z,9.)+.0110*step(.9975,rand.y))*unit/max(.25,-e.z)*sqrt(float(stride));
  float alpha=fine(size,1.5)*mix(1.,.62,m)*(1.-smoothstep(.90,1.,raw))*smoothstep(0.,.03,raw); alpha*=mix(1.,.30,step(.9975,rand.y));
  col=vec4(c*alpha,alpha*.85); gl_PointSize=min(size,60.); if(-e.z<.1) gl_Position=vec4(2.,2.,2.,1.);
}`;
export const POINT_F = `in vec4 col; out vec4 o; void main(){ vec2 d=gl_PointCoord*2.-1.; float r=dot(d,d); if(r>1.) discard; float a=1.-r; o=col*a*a*1.7; }`;

/* The dust in the light. It gathers into answers and into threads between memories. */
export const SWARM_V = `${COMMON}${FINE}
uniform sampler2D before, after; uniform int cols; uniform float go, unit, spelled; out vec4 col;
void main(){
  ivec2 at=ivec2(gl_VertexID%cols,gl_VertexID/cols); vec4 a=texelFetch(before,at,0), b=texelFetch(after,at,0);
  float r=fract(float(gl_VertexID)*.61803); vec3 rand=fract(vec3(r*91.7,r*517.3,r*1733.1));
  float t=eased(go*1.55-.55*rand.x), m=4.*t*(1.-t), s=mix(a.w,b.w,t); vec3 p=mix(a.xyz,b.xyz,t);
  p+=flow(p*1.3+rand*.4)*m*(.10+.20*rand.y)+(rand-.5)*m*.18; p.z+=m*.3;
  float held=smoothstep(.40,.50,s)*(1.-m); vec3 free=flow(vec3(rand.x*9.,rand.y*7.,rand.z*8.)+time*.10); p+=free*mix(.07,.0012,held);
  vec3 e=seen(p); gl_Position=project(e);
  /* Dust shows only where the light reaches it. */
  float z=p.z-BACK, cone=.17+z*.30, inLight=smoothstep(cone*1.4,cone*.25,length(vec2(p.x,(p.y+.62)*.9)))*exp(-z*.30);
  float shine=mix(inLight*1.25+.005*step(.95,rand.z),1.,max(held,m*.8))*(.75+.25*sin(time*(.6+rand.x)+rand.y*40.));
  float close=smoothstep(.35,1.5,-e.z), focus=abs(-e.z-(cam.z-.3)), size=(.0024+.0034*rand.y*rand.y)*mix(1.,.80,held), wide=focus*.0042*(1.-held)*step(.80,rand.x); float spread=size/(size+wide); size=(size+wide)*unit/max(.25,-e.z);
  float alpha=fine(size,1.4)*mix(1.,spread*spread,.94)*shine*lamp*(s>.01?1.:0.)*mix(1.,close*.55,1.-held); if(cam.z<3.6&&held<.5) alpha*=step(fract(rand.z*7.),mix(.22,1.,smoothstep(1.8,3.6,cam.z))); alpha*=mix(mix(1.,.30,held),mix(1.,.16,spelled),smoothstep(.505,.515,s)*held);
  vec3 c=mix(vec3(1.,.46,.14),vec3(1.,.84,.58),.2+.8*rand.z); col=vec4(c*alpha*mix(1.5,1.15,held),0.); gl_PointSize=min(size,42.); if(alpha<.004) gl_Position=vec4(2.,2.,2.,1.);
}`;

/* The answer itself. The dust draws it first, then it settles into clean letters. */
export const WORD_V = `${COMMON} uniform vec4 place; out vec2 uv; void main(){ vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1); uv=vec2(q.x,1.-q.y); gl_Position=project(seen(vec3(place.xy+(q-.5)*place.zw,1.12))); }`;
export const WORD_F = `in vec2 uv; out vec4 o; uniform sampler2D word; uniform float spelled; void main(){ float a=texture(word,uv).a*spelled; o=vec4(mix(vec3(1.,.66,.34),vec3(1.,.90,.72),1.-uv.y*.8)*1.18*a,a); }`;

/* ---------- the lens ---------- */

export const DOWN_F = `in vec2 at; out vec4 o; uniform sampler2D from; uniform vec2 texel; uniform float first;
vec3 s(vec2 d){ vec3 c=min(texture(from,at+d*texel).rgb,vec3(12.)); if(first>.5){ float l=max(c.r,max(c.g,c.b)); c*=smoothstep(.95,1.9,l)*(1./(1.+l*.06)); } return c; }
void main(){ vec3 c=s(vec2(0.))*.125; c+=(s(vec2(-1.,-1.))+s(vec2(1.,-1.))+s(vec2(-1.,1.))+s(vec2(1.,1.)))*.125; c+=(s(vec2(-2.,0.))+s(vec2(2.,0.))+s(vec2(0.,-2.))+s(vec2(0.,2.)))*.0625; c+=(s(vec2(-2.,-2.))+s(vec2(2.,-2.))+s(vec2(-2.,2.))+s(vec2(2.,2.)))*.03125; o=vec4(c,1.); }`;
export const UP_F = `in vec2 at; out vec4 o; uniform sampler2D from; uniform vec2 texel; uniform float power;
void main(){ vec3 c=texture(from,at).rgb*4.; for(int i=0;i<4;i++){ vec2 d=vec2(float(i&1),float(i>>1))*2.-1.; c+=texture(from,at+d*texel).rgb; c+=2.*texture(from,at+(i==0?vec2(1.,0.):i==1?vec2(-1.,0.):i==2?vec2(0.,1.):vec2(0.,-1.))*texel).rgb; } o=vec4(c/16.*power,1.); }`;
/** Shafts of light: the bright parts, smeared away from the door. */
export const RAYS_F = `in vec2 at; out vec4 o; uniform sampler2D from; uniform vec2 door;
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
void main(){ vec2 way=(door-at)/22.*.92, p=at+way*hash(gl_FragCoord.xy); vec3 c=vec3(0.); float w=1.; for(int i=0;i<22;i++){ c+=texture(from,p).rgb*w; w*=.945; p+=way; } o=vec4(c/13.,1.); }`;
export const FINAL_F = `${NOISE}${OUTPUT} in vec2 at; out vec4 o; uniform sampler2D picture, bloom, rays; uniform float beat, glow, day, shafts, flood, low;
void main(){
  vec3 c=texture(picture,at).rgb+(glow>0.?texture(bloom,at).rgb*.096+texture(rays,at).rgb*shafts:vec3(0.));
  /* On a phone the words stand on the floor, so the floor is darker there. */
  c=mix(c,vec3(.0040,.0105,.0095),low*.90*smoothstep(.60,.44,at.y));
  vec2 e=at-.5; c*=1.-.42*dot(e,e)*(1.-flood); c=mix(c,vec3(1.05,.90,.70)+c*.3,flood); o=finish(c,gl_FragCoord.xy,beat)*(1.-day);
}`;
