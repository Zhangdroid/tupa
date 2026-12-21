/* The wall, the points and the light share one camera, one palette and one timeline. */
const COMMON = `
uniform vec4 cam, lens; uniform float time, build, lamp, dim; uniform vec3 light;
const float WALL=.32, BACK=-1.7;
vec3 seen(vec3 p){ float c=cos(cam.x), s=sin(cam.x); p=vec3(c*p.x+s*p.z, p.y-cam.w, -s*p.x+c*p.z); c=cos(cam.y); s=sin(cam.y); p=vec3(p.x, c*p.y-s*p.z, s*p.y+c*p.z); p.z-=cam.z; return p; }
vec4 project(vec3 e){ float n=.04, r=24.; return vec4(e.x*lens.x-lens.z*e.z, e.y*lens.y-lens.w*e.z, (-(r+n)*e.z-2.*r*n)/(r-n), -e.z); }
float eased(float x){ x=clamp(x,0.,1.); return x*x*x*(x*(x*6.-15.)+10.); }
float prog(float order, float lag){ return clamp((build-order*.62-lag*.12)/.26,0.,1.); }
vec3 flow(vec3 q){ return vec3(sin(q.y*2.7+q.z*1.9+time*.35), sin(q.z*2.3+q.x*3.1-time*.28), sin(q.x*2.9+q.y*2.1+time*.31)); }
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,s,-s,c); }
`;
const RAMP = `
const vec3 deep=vec3(.030,.066,.061), mid=vec3(.128,.276,.248), pale=vec3(.600,.735,.675), ember=vec3(.905,.485,.180), glow=vec3(1.,.945,.840);
vec3 shade(float tone, float warm){ vec3 cool=tone<.5?mix(deep,mid,smoothstep(0.,.5,tone)):mix(mid,pale,(tone-.5)*2.); vec3 c=mix(cool,ember,smoothstep(.04,.42,warm)); return mix(c,glow,smoothstep(.45,.92,warm)); }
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
vec3 cardColor(float memory, vec2 q){ vec2 cell=vec2(mod(memory,4.),floor(memory/4.)); vec2 uv=(cell+clamp(vec2(q.x+.5,.5-q.y),.006,.994))/4.; return textureLod(atlas,uv,0.).rgb; }
`;

export const SKY_V = `out vec2 at; void main(){ at=vec2(gl_VertexID&1, gl_VertexID>>1)*2.; gl_Position=vec4(at*2.-1.,.9999,1.); }`;
export const SKY_F = `in vec2 at; out vec4 o; uniform vec2 door; uniform float aspect, lamp, dim, dive;
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
void main(){
  vec3 c=mix(vec3(.050,.100,.094), vec3(.024,.050,.047), smoothstep(.0,1.,at.y));
  vec2 d=(at*2.-1.-door)*vec2(aspect,1.);
  c+=vec3(.62,.30,.10)*exp(-dot(d,d)*1.4)*.20*lamp*(1.-.5*dim);
  c=mix(c,mix(vec3(.90,.47,.17),vec3(1.,.90,.72),exp(-dot(d,d)*1.2)),dive);
  c*=.93+.14*hash(floor(gl_FragCoord.xy));
  o=vec4(c,1.);
}`;

/* One rectangle for each memory: afloat, as a brick in the wall, or opened in front of it. */
export const BRICK_V = `${COMMON}${CARDS}
uniform float backing, appear; out vec2 q, homeAt; out float show, bright, tOpen, depth; flat out vec4 info; flat out float landed;
void main(){
  int i=gl_InstanceID; q=vec2(gl_VertexID&1, gl_VertexID>>1)-.5;
  vec4 h=row(i,0), a=row(i,2), s=row(i,3), op=row(i,4), ex=row(i,5);
  float t0=prog(a.w,0.), t1=prog(a.w,1.); landed=smoothstep(.72,1.,t1); tOpen=eased(ex.x);
  vec3 p; vec2 b=brick;
  if(backing>.5){ p=vec3(h.xy+q*b,WALL-.02); show=smoothstep(.5,1.,t1); }
  else if(t0<.5&&t1<.6){ if(row(i,1).w<0.){ gl_Position=vec4(2.,2.,2.,1.); return; } p=floating(i,q); float leave=smoothstep(0.,.2,t0); p+=flow(p*2.+q.xyx)*leave*.12; show=(1.-leave)*smoothstep(0.,1.,clamp(appear*2.2-a.w*1.2,0.,1.)); }
  else {
    float lift=s.z; vec2 e=q*b*.982*(1.+lift*.10); float tilt=lift*.16*(1.-tOpen);
    vec3 home=vec3(h.xy+e, WALL+.006+lift*.12+q.y*tilt*b.y*2.);
    vec3 up=op.xyz+vec3(rot(ex.y+.018*sin(time*.7+float(i)))*(q*b*op.w),0.); up.y+=.012*sin(time*.9+float(i)*2.);
    p=mix(home,up,tOpen); p.z+=sin(tOpen*3.14159)*.25; show=landed;
  }
  homeAt=h.xy+q*b; info=vec4(s.x,s.y,s.z,0.); bright=ex.w;
  vec3 e=seen(p); depth=-e.z; gl_Position=project(e); if(show<.004) gl_Position=vec4(2.,2.,2.,1.);
}`;
export const BRICK_F = `${RAMP}
in vec2 q, homeAt; in float show, bright, tOpen, depth; flat in vec4 info; flat in float landed; out vec4 o;
uniform sampler2D atlas; uniform vec2 brick, edge; uniform vec3 light; uniform float lamp, dim, backing, px;
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float soft(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
void main(){
  vec2 g=floor(gl_FragCoord.xy/px); float n=hash(g), n2=hash(g+71.3);
  float near=length(vec2(homeAt.x,max(0.,homeAt.y-.12)))-.62;
  if(landed>.5 && tOpen<.02 && near<.115) discard;
  float cloud=soft(homeAt*2.6)*.6+soft(homeAt*7.)*.4;
  float keep=smoothstep(edge.x,edge.x+1.15,homeAt.x)*smoothstep(edge.y,edge.y-1.0,homeAt.x)*smoothstep(1.98,.95,homeAt.y);
  keep=clamp(keep*1.5-.42*cloud*(1.-keep)*1.6,0.,1.); keep=mix(1.,keep,landed*(1.-smoothstep(0.,.3,tOpen)));
  if(n2>pow(keep,1.35)*show) discard;
  float spill=exp(-length((homeAt-vec2(0.,-1.02))*vec2(.95,1.35))*1.35)*.30*lamp;
  float hand=light.z*exp(-dot(homeAt-light.xy,homeAt-light.xy)*3.4);
  if(backing>.5){ float open=smoothstep(.0,.5,tOpen); vec3 c=shade(.02,spill*.3); c=mix(c,mix(ember,glow,smoothstep(.75,0.,length(q)*1.5))*(.72+.3*n),open); o=vec4(c*(1.-dim*.45),1.); return; }
  vec2 m=(.5-abs(q))*brick; float side=min(m.x,m.y);
  float tone=.30+(info.y-.5)*.20+.05*smoothstep(-.8,1.,homeAt.y)-.16*smoothstep(.9,2.3,abs(homeAt.x))+(cloud-.5)*.12-.13*exp(-max(near-.12,0.)*8.);
  tone+= side<.0045 ? (q.y>0.&&m.y<=m.x ? .16 : q.x<0.&&m.x<m.y ? .07 : -.11) : 0.;
  tone+=(n-.5)*.17+(step(.985,n)*.2);
  vec3 stoneC=shade(clamp(tone,0.,1.),spill+hand*.16);
  vec2 cell=vec2(mod(info.x,4.),floor(info.x/4.)); vec2 uv=(cell+clamp(vec2(q.x+.5,.5-q.y),.004,.996))/4.;
  vec3 pic=texture(atlas,uv).rgb; float calmGrain=landed>.5?tOpen:0.;
  pic*=1.+(n-.5)*mix(.06,.03,calmGrain);
  float far=landed>.5?0.:smoothstep(5.8,11.5,depth); pic=mix(pic,vec3(.045,.088,.083),far*.86);
  pic*=landed>.5?mix(.92,1.,tOpen):.94;
  float r=landed>.5?max(info.z,smoothstep(0.,.25,tOpen)):1.;
  vec3 c=mix(stoneC,pic,step(n2*.96+.02,r));
  c+=ember*hand*.10*(1.-r);
  float d=dim*(1.-smoothstep(0.,.4,tOpen)); c=mix(c,c*.30,d);
  o=vec4(c,1.);
}`;

/* The ground in front of the wall, with the light of the door lying on it. */
export const FLOOR_V = `${COMMON} out vec2 g; void main(){ g=vec2(mix(-4.,4.,float(gl_VertexID&1)),mix(.30,3.2,float(gl_VertexID>>1))); gl_Position=project(seen(vec3(g.x,-1.001,g.y))); }`;
export const FLOOR_F = `${RAMP} in vec2 g; out vec4 o; uniform float lamp, dim, build, px; uniform vec2 edge;
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
void main(){
  vec2 s=floor(gl_FragCoord.xy/px); float n=hash(s), n2=hash(s+17.7), z=g.y-.32;
  vec2 slab=vec2(g.x/.42+mod(floor(g.y/.26),2.)*.5,g.y/.26), f=abs(fract(slab)-.5); float each=hash(floor(slab))-.5;
  float wide=.50+z*.50, beam=smoothstep(wide*1.3,wide*.25,abs(g.x))*smoothstep(2.5,-.5,z), halo=exp(-length(vec2(g.x*.62,z*.9))*1.7)*.30;
  float warm=(beam*.60+halo)*(.9+each*.35)*lamp; float tone=.20+each*.10+(n-.5)*.16-(f.x>.485||f.y>.47?.09:0.);
  float keep=smoothstep(2.4,.1,z)*smoothstep(edge.x,edge.x+1.5,g.x)*smoothstep(edge.y,edge.y-1.2,g.x); keep=max(keep*.85,beam);
  if(n2>smoothstep(.55,.95,build)) discard;
  vec3 c=shade(clamp(tone,0.,1.),clamp(warm*(1.+(n-.5)*.4),0.,.62)); c=mix(vec3(.040,.080,.075)*(.93+.14*n),c,clamp(keep*1.25-n2*.3*(1.-keep),0.,1.)); o=vec4(c*(1.-dim*.6),1.);
}`;

export const POINT_V = `${COMMON}${RAMP}${CARDS}
uniform sampler2D home, look, source; uniform int cols, stride; uniform float base, dpr, unit, appear; out vec4 col;
void main(){
  int id=gl_VertexID*stride; ivec2 at=ivec2(id%cols,id/cols);
  vec4 h=texelFetch(home,at,0), l=texelFetch(look,at,0), f=texelFetch(source,at,0);
  float r=h.w; vec3 rand=fract(vec3(r*91.7,r*517.3,r*1733.1)); int i=int(f.x+.5);
  float order=row(i,2).w, t=eased(prog(order,rand.x)), m=4.*t*(1.-t);
  vec3 a=floating(i,f.yz), p=mix(a,h.xyz,t), n=flow(p*1.15+rand*.3);
  p+=n*m*(.16+.20*rand.y)+(rand-.5)*m*.34; p.z+=m*.35;
  float loose=(1.-l.w)*(1.-f.w); p+=n*(.0015+.010*loose)*t;
  vec3 e=seen(p); if(base>.5) e.z-=.02; gl_Position=project(e);
  float hand=light.z*exp(-dot(h.xy-light.xy,h.xy-light.xy)*3.4)*smoothstep(-.3,.3,h.z);
  float warm=l.y*mix(1.,lamp,smoothstep(.02,.2,l.y)), spark=step(.975,rand.y)*(1.-l.y);
  vec3 stoneC=shade(clamp(l.x*.86+spark*.2,0.,1.),warm*lamp+hand*.14*(1.-l.y));
  vec3 c=mix(cardColor(row(i,3).x,f.yz)*.9,stoneC,smoothstep(.35,.95,t));
  c*=1.+(base>.5?0.:(rand.y-.5)*.22); c*=mix(1.,.36,dim*smoothstep(.5,1.,t));
  float near=1./max(.25,-e.z), size;
  if(base>.5) size=mix(.0150,.0084,smoothstep(-1.5,-.4,h.z))*l.w*smoothstep(.93,1.,t); else size=.0036*max(.55,l.z)*(.72+.5*rand.x*rand.x)*mix(1.,.9+.8*step(.95,rand.z),m);
  if(t<=0.) size*=.0; if(f.w>.5) size*=1.-smoothstep(.96,1.,t);
  size*=unit*dpr*near*sqrt(float(stride)/(base>.5?3.:1.));
  col=vec4(c,1.); gl_PointSize=clamp(size,1.,22.*dpr);
  if(-e.z<.08||size<.18) gl_Position=vec4(2.,2.,2.,1.);
}`;
export const POINT_F = `in vec4 col; out vec4 o; void main(){ vec2 d=gl_PointCoord-.5; if(dot(d,d)>.26) discard; o=col; }`;

/* The dust that lives in the light: it spells answers and draws the lines between memories. */
export const SWARM_V = `${COMMON}
uniform sampler2D before, after; uniform int cols; uniform float go, dpr, unit; out vec4 col;
void main(){
  ivec2 at=ivec2(gl_VertexID%cols,gl_VertexID/cols); vec4 a=texelFetch(before,at,0), b=texelFetch(after,at,0);
  float r=fract(float(gl_VertexID)*.61803); vec3 rand=fract(vec3(r*91.7,r*517.3,r*1733.1));
  float t=eased(go*1.55-.55*rand.x), m=4.*t*(1.-t); vec3 p=mix(a.xyz,b.xyz,t), n=flow(p*1.3+rand*.4);
  float s=mix(a.w,b.w,t); p+=n*m*(.10+.16*rand.y)+(rand-.5)*m*.22; p+=n*mix(.05,.0010,smoothstep(.3,.5,s));
  p.z+=m*.3; vec3 e=seen(p); gl_Position=project(e);
  float size=.0042*(.7+.7*rand.y*rand.y)*(s+m*.7)*unit*dpr/max(.3,-e.z);
  col=vec4(mix(vec3(.93,.52,.20),vec3(1.,.93,.80),.25+.75*rand.z)*mix(.55,1.,smoothstep(.40,.50,s)),1.); gl_PointSize=max(1.,size);
  if(size<.35||lamp<.3) gl_Position=vec4(2.,2.,2.,1.);
}`;

export const GLOW_V = `${COMMON} uniform vec4 spot; out vec2 q; void main(){ q=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; vec3 e=seen(spot.xyz); e.xy+=q*spot.w; gl_Position=project(e); }`;
export const GLOW_F = `in vec2 q; out vec4 o; uniform float power; uniform vec3 tint; float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
void main(){ float d=max(0.,1.-length(q)); o=vec4(tint*d*d*d*power*(.86+.28*hash(floor(gl_FragCoord.xy))),0.); }`;
