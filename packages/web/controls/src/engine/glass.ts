import { paintGloss } from '../icon';
import type { GlassItem, Rgb, Shape } from './materials';
import { Strain } from './strain';

type Box = [left: number, top: number, right: number, bottom: number];
type Uniform =
  | 'uA'
  | 'uAd'
  | 'uB1'
  | 'uB2'
  | 'uB3'
  | 'uBase'
  | 'uBox'
  | 'uBz'
  | 'uCh'
  | 'uD'
  | 'uDark'
  | 'uDimA'
  | 'uDir'
  | 'uFrost'
  | 'uGlow'
  | 'uH'
  | 'uHasTx'
  | 'uImg'
  | 'uImgS'
  | 'uIn'
  | 'uK'
  | 'uLd'
  | 'uLq'
  | 'uLqC'
  | 'uM'
  | 'uMag'
  | 'uMode'
  | 'uN'
  | 'uOp'
  | 'uPage'
  | 'uShade'
  | 'uDusk'
  | 'uNight'
  | 'uStrength'
  | 'uPtr'
  | 'uRd'
  | 'uRes'
  | 'uRim'
  | 'uS'
  | 'uSat'
  | 'uSh'
  | 'uShB'
  | 'uTint'
  | 'uTx'
  | 'uVH';
type Uniforms = Record<Uniform, WebGLUniformLocation | null>;
interface Program {
  p: WebGLProgram;
  u: Uniforms;
}
interface Target {
  t: WebGLTexture;
  f: WebGLFramebuffer;
  w: number;
  h: number;
  m?: WebGLTexture;
}
/** Canvases on the page: under the content, over the content, and over the toolbar. */
export interface Canvases {
  under: HTMLCanvasElement;
  over: HTMLCanvasElement;
  top: HTMLCanvasElement;
}
/** Where a scene draws in this frame, in device pixels of a framebuffer. */
export interface SceneTarget {
  /** Null is the canvas itself. */
  framebuffer: WebGLFramebuffer | null;
  /** Left, bottom, width and height, for `gl.viewport`. */
  viewport: [x: number, y: number, width: number, height: number];
  /** Device pixels for each CSS pixel. */
  ratio: number;
  /** The graphics chip falls behind, so draw less. Late frames alone do not mean that. */
  behind: boolean;
}
/** The app's own drawing in place of the backdrop. All glass above it refracts it. */
export interface Scene {
  /** Runs before the first frame and again after the stage starts over. */
  start: (gl: WebGL2RenderingContext) => void;
  /** Draws one frame over the backdrop, with one color output. */
  draw: (gl: WebGL2RenderingContext, target: SceneTarget) => void;
}
/** Everything the renderer needs for one frame. */
export interface Frame {
  scenes: { scene: Scene; box: DOMRect; pinned: boolean }[];
  dark: boolean;
  scroll: number;
  /** The page shows its photo itself, so the canvas holds only the glass over it. */
  photo: boolean;
  /** Only a scene moves, and nobody touches the page. The glass may then lag a few frames. */
  calm: boolean;
  px: number;
  py: number;
  lx: number;
  ly: number;
  main: HTMLElement;
  dockRoot: HTMLElement | undefined;
  /** Cards that the page draws itself. They matter only to the glass that floats over them. */
  plain: GlassItem[];
  panels: GlassItem[];
  controls: GlassItem[];
  lenses: GlassItem[];
  menus: GlassItem[];
  menuHl: GlassItem[];
  menuRoot: HTMLElement | undefined;
  dock: GlassItem[];
  dockLens: GlassItem[];
  scrim: number;
  sheet: GlassItem[];
  sheetCtl: GlassItem[];
  sheetLens: GlassItem[];
  /** The part of the sheet that scrolls. Its glass scrolls along on a canvas of its own. */
  sheetBody: SheetBody | undefined;
}

export interface SheetBody {
  /** Lies in the scrolling part, is as large as its content and holds only the canvas. */
  holder: HTMLElement;
  canvas: HTMLCanvasElement;
  box: DOMRect;
  scroll: number;
  controls: GlassItem[];
  lenses: GlassItem[];
}

/** Darkens a photo towards the page color, so that words on it can be read. */
export interface PhotoShade {
  /** Where the words begin before the page scrolls, in pixels from its top. */
  from: number;
  /** From 0 to 1. A bright photo needs more. */
  strength: number;
  /** The words stay in place while the page scrolls, such as in a column of their own. */
  still?: boolean | undefined;
}

/**
 * The shade holds still like the photo. In its place the whole photo gets darker, from 0 to 1, while
 * the page scrolls. Words that scroll leave the shade soon. For still ones it is only an effect.
 */
export const dusk = (scroll: number, height: number, still = false) => {
  const way = Math.min(1, Math.max(0, scroll / (height * (still ? 0.9 : 0.16))));
  return still ? 0.5 * way * way * (3 - 2 * way) : way;
};

/**
 * Glass renderer. One WebGL2 context draws every surface. The DOM keeps layout, text, focus and
 * accessibility. Each frame this module takes element rectangles in viewport pixels and draws the
 * material behind (or, for lenses, over) them. Nothing runs while the page is still.
 */
export const Glass = (() => {
  const OV = 120; // Extra canvas height above and below the viewport, so fast scrolling shows no gap
  const VS = `#version 300 es
in vec2 a;uniform vec4 uBox;uniform vec2 uRes;void main(){vec2 p=mix(uBox.xy,uBox.zw,a);gl_Position=vec4(p.x/uRes.x*2.-1.,1.-p.y/uRes.y*2.,0,1);}`;
  const HEAD = `#version 300 es
precision highp float;uniform vec2 uRes;
vec2 px(){return vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);}`;

  const BACK =
    HEAD +
    `
uniform float uStrength,uDusk;uniform vec3 uPage,uNight,uShade;uniform vec2 uImgS;uniform sampler2D uImg;out vec4 o;
void main(){
  if(uImgS.x<1.){o=vec4(uPage,1);return;}
  vec2 u=px()/uRes-.5;float A=uRes.x/uRes.y,B=uImgS.x/uImgS.y;
  if(A>B)u.y*=B/A;else u.x*=A/B;
  float y=px().y,a=smoothstep(uShade.x-uShade.y,uShade.x,y);
  a=max(a,.8*(1.-smoothstep(uShade.z,uShade.z+uShade.y*.6,y)));
  a=1.-(1.-a)*(1.-uDusk);
  o=vec4(mix(texture(uImg,vec2(u.x+.5,.5-u.y)).rgb,uNight,a*uStrength),1);}`;
  /** Glass blurs what is behind it, so it needs only a small copy of a photo, this wide. */
  const PHOTO_WIDTH = 1024;

  const COPY =
    HEAD +
    `uniform sampler2D uA,uM,uB1;uniform float uMode,uDimA;out vec4 o;
void main(){vec2 u=gl_FragCoord.xy/uRes;vec4 c=texture(uA,u);
 if(uMode<.5)o=vec4(c.rgb,1);else if(uMode<1.5)o=c;else if(uMode<2.5){vec4 m=texture(uM,u);o=vec4(c.rgb*(m.a>.999?1.:m.r),m.a);}else if(uMode<3.5)o=vec4(0,0,0,uDimA);
 else{float m=texture(uM,u).r;o=m<=0.?vec4(0):vec4(max(c.rgb-texture(uB1,u).rgb*(1.-m),0.),m);}}`;
  const BLUR =
    HEAD +
    `uniform sampler2D uA;uniform vec2 uDir;out vec4 o;
void main(){vec2 u=gl_FragCoord.xy/uRes;vec3 c=texture(uA,u).rgb*.1964;
 c+=(texture(uA,u+uDir*1.411).rgb+texture(uA,u-uDir*1.411).rgb)*.2969;
 c+=(texture(uA,u+uDir*3.294).rgb+texture(uA,u-uDir*3.294).rgb)*.0945;
 c+=(texture(uA,u+uDir*5.176).rgb+texture(uA,u-uDir*5.176).rgb)*.0104;o=vec4(c,1);}`;

  const GLASS =
    HEAD +
    `
uniform float uD;uniform int uN;uniform vec4 uS[3];uniform float uRd[3];uniform float uK;
uniform vec4 uTint;uniform float uAd,uDark,uFrost,uBz,uH,uBase,uCh,uMag,uSh,uShB,uRim,uIn,uOp,uGlow,uSat;
uniform vec2 uPtr,uLd;uniform vec4 uLq;uniform vec3 uLqC;
uniform sampler2D uA,uB1,uB2,uB3,uTx;uniform float uHasTx,uMode;
layout(location=0)out vec4 o;layout(location=1)out vec4 om;
float rr(vec2 p,vec4 s,float r){vec2 h=s.zw;r=min(r,min(h.x,h.y));vec2 q=abs(p-s.xy)-h+r;
  float n=r>min(h.x,h.y)-1.?2.:2.5;vec2 m=max(q,0.);float l=n<2.1?length(m):pow(pow(m.x,n)+pow(m.y,n),1./n);
  return l+min(max(q.x,q.y),0.)-r;}
float sd(vec2 p){float d=rr(p,uS[0],uRd[0]);for(int i=1;i<uN;i++){float e=rr(p,uS[i],uRd[i]);
  if(uK>.5){float h=max(uK-abs(d-e),0.)/uK;d=min(d,e)-h*h*h*uK*(1./6.);}else d=min(d,e);}return d;}
vec3 sm(vec2 p,float f){vec2 u=vec2(p.x,uRes.y-p.y)/uRes;
  if(f<=0.)return texture(uA,u).rgb;
  if(f<1.)return mix(texture(uA,u).rgb,texture(uB1,u).rgb,f);
  if(f<2.)return mix(texture(uB1,u).rgb,texture(uB2,u).rgb,f-1.);
  return mix(texture(uB2,u).rgb,texture(uB3,u).rgb,min(f-2.,1.));}
vec4 tx(vec2 p){return texture(uTx,vec2(p.x,uRes.y-p.y)/uRes);}
float lu(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
float hs(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
void main(){
  vec2 p=px();float d=sd(p),cov=clamp(.5-d,0.,1.);
  float s=0.;if(uSh>0.){float e=sd(p-vec2(0,uShB*.42));float w=smoothstep(uShB,-uShB*.55,e);s=uSh*w*w;s+=uSh*.15*exp(-max(d,0.)/(1.6*uD));}
  if(cov<=0.&&s<.003)discard;
  vec3 c=vec3(0);
  if(cov>0.){
    vec2 e=vec2(1.,0.);vec2 g=vec2(sd(p+e.xy)-sd(p-e.xy),sd(p+e.yx)-sd(p-e.yx));float gl=length(g);vec2 n=gl>1e-4?g/gl:vec2(0);
    float ins=max(-d,0.);
    vec3 far=sm(p,3.);float L=lu(far);
    if(uIn>.5){ // Recessed: no refraction, only a faint inner shadow
      c=mix(sm(p,1.),uTint.rgb,uTint.a);
      if(uLq.w>.5){ // Liquid fill: its surface tilts with speed
        float yy=(p.y-uS[0].y)/uS[0].w;
        float X=uLq.x+uLq.y*yy+uD*1.3*sin(yy*3.+uLq.z)*min(1.,abs(uLq.y)*.12);
        float q=X-p.x,f=clamp(q+.5,0.,1.);
        vec3 lc=uLqC;c=mix(c,lc,f);}
      float i2=max(-sd(p-vec2(0,2.4*uD)),0.);c*=1.-(uLq.w>.5?0.:mix(.045,.12,uDark))*exp(-i2/(2.*uD));
    }else{
      float t=clamp(ins/uBz,0.,1.),a=1.-t;
      float h=pow(max(1.-a*a*a*a,1e-4),.25);
      float sl=min(a*a*a/pow(max(1.-a*a*a*a,1e-3),.75),2.6)*uH/uBz;
      vec3 N=normalize(vec3(n*sl,1.));vec3 r=refract(vec3(0,0,-1),N,1./1.5);
      vec2 dp=r.xy/-r.z*(h*uH+uBase);
      vec2 b=p-(p-uS[0].xy)*uMag;
      if(uCh>0.){c.r=sm(b+dp*(1.-uCh),uFrost).r;c.g=sm(b+dp,uFrost).g;c.b=sm(b+dp*(1.+uCh),uFrost).b;}else c=sm(b+dp,uFrost);
      c=max(mix(vec3(lu(c)),c,uSat),0.);
      float off=uDark>.5?smoothstep(.16,.8,L):smoothstep(.72,.12,L);
      float ta=clamp(uTint.a+uAd*off,0.,.97);
      c=mix(c,uTint.rgb,ta);
      if(uHasTx>.5){ // Refract text separately and put it over the tint, so it stays crisp at rest
        vec2 q=b+dp;vec4 tg=tx(q),tr=uCh>0.?tx(b+dp*(1.-uCh*1.6)):tg,tb=uCh>0.?tx(b+dp*(1.+uCh*1.6)):tg;
        c=c*(1.-vec3(tr.a,tg.a,tb.a))+vec3(tr.r,tg.g,tb.b);}
      float dl=dot(n,uLd);
      c+=.05*uRim*exp(-ins/(7.*uD))*max(dl,0.);
      float gp=uGlow*exp(-dot(p-uPtr,p-uPtr)/(uD*uD*4200.));
      c+=gp*.10*(uDark>.5?1.:-.5);
      float ln=exp(-pow((ins-.75*uD)/(.62*uD),2.));
      float sp=.45+.55*max(dl,0.)+.2*max(-dl,0.);
      c+=ln*sp*uRim;
    }
    c+=(hs(p)-.5)/255.;
  }
  float al=(cov+s*(1.-cov))*uOp;
  o=vec4(clamp(c,0.,1.)*cov*uOp,al);om=vec4((uMode>.5?al:cov*uOp),0,0,al);
}`;

  let gl: WebGL2RenderingContext;
  let strain: Strain | undefined;
  let vao: WebGLVertexArrayObject;
  let cv: HTMLCanvasElement, top1: HTMLCanvasElement, top2: HTMLCanvasElement;
  let c1: CanvasRenderingContext2D, c2: CanvasRenderingContext2D;
  let tcv: HTMLCanvasElement, tc: CanvasRenderingContext2D;
  let texT: WebGLTexture, imgT: WebGLTexture;
  // The painted text of the page, the toolbar and the menu, each with what it shows now
  let painted: Record<
    'main' | 'dock' | 'menu',
    { t: WebGLTexture; key: string; w: number; h: number }
  >;
  let started = new WeakSet<Scene>();
  /** Scenes that failed. They are left out, and the page color shows in their place. */
  let broken = new WeakSet<Scene>();
  let pinned = false;
  let fonts = 0;
  let rg: Range;
  let P: Record<'back' | 'copy' | 'blur' | 'glass', Program>;
  let tex: Record<
    'back' | 'acc' | 'src' | 'base' | 'p1' | 'p2' | 'p3' | 'q1' | 'q2' | 'q3',
    Target
  > | null = null;
  /** The glass without what is behind it. Exists once there is a photo or a scene. */
  let clear: Target | null = null;
  let W = 0,
    H = 0,
    D = 1,
    cw = 0,
    ch = 0,
    quality = 1,
    ok = false;
  let img: HTMLCanvasElement | null = null;
  let shade: PhotoShade = { from: 0, strength: 0 };
  let shadedAt = -1;
  let page: Rgb = [1, 1, 1];
  let night: Rgb = [0, 0, 0];

  /** Hands a program to the driver without waiting for it. On a new phone that takes a second or more. */
  const prepare = (f: string) => {
    const p = gl.createProgram();
    const shaders: WebGLShader[] = [];
    for (const [t, s] of [
      [gl.VERTEX_SHADER, VS],
      [gl.FRAGMENT_SHADER, f],
    ] as const) {
      const h = gl.createShader(t)!;
      gl.shaderSource(h, s);
      gl.compileShader(h);
      gl.attachShader(p, h);
      shaders.push(h);
    }
    gl.bindAttribLocation(p, 0, 'a');
    gl.linkProgram(p);
    return { p, shaders };
  };
  type Prepared = ReturnType<typeof prepare>;
  /** Waits for the driver, if it is not done. */
  const finish = ({ p, shaders }: Prepared): Program => {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS))
      throw Error(
        shaders.map((h) => gl.getShaderInfoLog(h)).join('') || (gl.getProgramInfoLog(p) ?? 'link'),
      );
    const u = {} as Uniforms,
      n: number = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const k = gl.getActiveUniform(p, i)!.name.replace('[0]', '');
      u[k as Uniform] = gl.getUniformLocation(p, k);
    }
    return { p, u };
  };
  const mk = (w: number, h: number) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ] as const)
      gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  };
  const target = (w: number, h: number, mask = false): Target => {
    const t = mk(w, h),
      f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    if (mask) {
      const m = mk(w, h);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, m, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      return { t, f, w, h, m };
    }
    return { t, f, w, h };
  };
  const drop = (o: Target) => {
    gl.deleteTexture(o.t);
    if (o.m) gl.deleteTexture(o.m);
    gl.deleteFramebuffer(o.f);
  };
  const onLost = (e: Event) => {
    e.preventDefault();
    ok = false;
    tex = clear = null;
    started = new WeakSet();
    broken = new WeakSet();
    document.documentElement.classList.remove('t-gl');
  };

  const unpack = (own: boolean) => {
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, own);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, own);
  };
  let waiting: ReturnType<typeof setTimeout> | undefined;
  /**
   * Says whether there will be glass. The page does not wait for it: `drawn` is called once it can be
   * drawn, which is at once when the driver has the programs already or can't be asked.
   */
  function init(canvases: Canvases, drawn: () => void) {
    clearTimeout(waiting);
    cv = canvases.under;
    const context = cv.getContext('webgl2', {
      alpha: true,
      antialias: false,
      premultipliedAlpha: true,
      powerPreference: 'high-performance',
    });
    if (!context) return false;
    gl = context;
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    const programs = {
      back: prepare(BACK),
      copy: prepare(COPY),
      blur: prepare(BLUR),
      glass: prepare(GLASS),
    };
    const look = () => {
      if (gl.isContextLost()) return;
      const isReady =
        !parallel ||
        Object.values(programs).every(({ p }) =>
          gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR),
        );
      if (!isReady) return void (waiting = setTimeout(look, 16));
      try {
        P = {
          back: finish(programs.back),
          copy: finish(programs.copy),
          blur: finish(programs.blur),
          glass: finish(programs.glass),
        };
      } catch (e) {
        return console.warn(e);
      }
      complete(canvases);
      drawn();
    };
    look();
    return true;
  }
  function complete({ over, top }: Canvases) {
    top1 = over;
    top2 = top;
    strain = new Strain(gl);
    vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    tcv = document.createElement('canvas');
    rg = document.createRange();
    tc = tcv.getContext('2d')!;
    c1 = top1.getContext('2d')!;
    c2 = top2.getContext('2d')!;
    painted = {
      main: { t: mk(1, 1), key: '', w: 1, h: 1 },
      dock: { t: mk(1, 1), key: '', w: 1, h: 1 },
      menu: { t: mk(1, 1), key: '', w: 1, h: 1 },
    };
    texT = painted.main.t;
    imgT = mk(1, 1);
    unpack(true);
    cv.addEventListener('webglcontextlost', onLost);
    ok = true;
  }
  function destroy() {
    clearTimeout(waiting);
    if (!ok) return;
    ok = false;
    cv.removeEventListener('webglcontextlost', onLost);
    if (tex) Object.values(tex).forEach(drop);
    tex = null;
    if (clear) drop(clear);
    clear = null;
    for (const { t } of Object.values(painted)) gl.deleteTexture(t);
    gl.deleteTexture(imgT);
    started = new WeakSet();
    gl.deleteVertexArray(vao);
    for (const { p } of Object.values(P)) gl.deleteProgram(p);
    img = null;
  }
  /**
   * The height of the screen without the bars of the browser. A phone slides them away during a
   * scroll, and the glass has to reach the new edge without a new size in the middle of it.
   */
  function tallest() {
    const ruler = document.createElement('div');
    ruler.style.cssText = 'position:fixed;visibility:hidden;height:100lvh';
    document.documentElement.append(ruler);
    const height = ruler.offsetHeight;
    ruler.remove();
    return Math.max(innerHeight, height);
  }
  /** Sets the size again after a change of the screen. A new size empties the canvases. */
  function size() {
    const w = document.documentElement.clientWidth;
    const h = tallest();
    const d = Math.min(devicePixelRatio || 1, 2) * quality;
    if (tex && w === W && h === H && d === D) return;
    W = w;
    H = h;
    D = d;
    cw = Math.round(W * D);
    ch = Math.round((H + OV * 2) * D);
    cv.width = cw;
    cv.height = ch;
    for (const c of [cv, top1]) {
      c.style.width = W + 'px';
      c.style.height = H + OV * 2 + 'px';
    }
    top1.width = cw;
    top1.height = ch;
    top2.width = cw;
    top2.height = Math.round(H * D);
    top2.style.width = W + 'px';
    top2.style.height = H + 'px';
    for (const layer of Object.values(painted)) layer.key = '';
    if (tex) Object.values(tex).forEach(drop);
    if (clear) drop(clear);
    clear = null;
    const part = (s: number) => target(Math.max(1, (cw / s) | 0), Math.max(1, (ch / s) | 0));
    tex = {
      back: target(cw, ch),
      acc: target(cw, ch, true),
      src: target(cw, ch),
      base: target(cw, ch),
      p1: part(2),
      q1: part(2),
      p2: part(4),
      q2: part(4),
      p3: part(8),
      q3: part(8),
    };
    dirtyBack = true;
    reused = Infinity;
    sleeping = '';
  }
  let dirtyBack = true;
  /** How far glass reads around itself, in pixels: the bend plus the widest blur. */
  const REACH = 110;
  /**
   * How many frames glass keeps its picture while a scene moves behind it. Bending and blurring costs
   * more than most scenes, and nobody sees that a blurred picture is a few hundredths of a second old.
   * While someone scrolls or points, it is one frame, and glass that moves itself is always new.
   */
  const LAG = { calm: 3, touched: 1 };
  let mainRoot: HTMLElement;
  const use = (p: Program, t: Target | null) => {
    gl.useProgram(p.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.f : null);
    const w = t ? t.w : cw,
      h = t ? t.h : ch;
    gl.viewport(0, 0, w, h);
    gl.uniform2f(p.u.uRes, w, h);
    return p.u;
  };
  const bind = (i: number, t: WebGLTexture, l: WebGLUniformLocation | null) => {
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.uniform1i(l, i);
  };
  const quad = (u: Uniforms, x0: number, y0: number, x1: number, y1: number) => {
    gl.uniform4f(u.uBox, x0, y0, x1, y1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
  /** The parts of the canvas around some glass, in device pixels. Nothing else has to be copied. */
  const around = (boxes: Box[]) =>
    merge(boxes)
      .map((b): Box => [
        Math.max(0, Math.floor(b[0] * D)),
        Math.max(0, Math.floor((b[1] + OV) * D)),
        Math.min(cw, Math.ceil(b[2] * D)),
        Math.min(ch, Math.ceil((b[3] + OV) * D)),
      ])
      .filter((b) => b[2] > b[0] && b[3] > b[1]);
  const blit = (a: Target, b: Target, boxes: Box[] = [[0, 0, cw, ch]]) => {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, a.f);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, b.f);
    if (b.m) gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
    for (const [x, y, X, Y] of boxes)
      gl.blitFramebuffer(
        x,
        ch - Y,
        X,
        ch - y,
        x,
        ch - Y,
        X,
        ch - y,
        gl.COLOR_BUFFER_BIT,
        gl.NEAREST,
      );
    if (b.m) gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  };
  const pyramid = (t: NonNullable<typeof tex>, boxes: Box[]) => {
    const part = (u: Uniforms, to: Target) => {
      const [sx, sy] = [to.w / cw, to.h / ch];
      for (const [x, y, X, Y] of boxes)
        quad(u, Math.floor(x * sx), Math.floor(y * sy), Math.ceil(X * sx), Math.ceil(Y * sy));
    };
    gl.disable(gl.BLEND);
    let s = t.src;
    for (const [q, p] of [
      [t.q1, t.p1],
      [t.q2, t.p2],
      [t.q3, t.p3],
    ] as const) {
      let u = use(P.blur, q);
      bind(0, s.t, u.uA);
      gl.uniform2f(u.uDir, 1 / q.w, 0);
      part(u, q);
      u = use(P.blur, p);
      bind(0, q.t, u.uA);
      gl.uniform2f(u.uDir, 0, 1 / p.h);
      part(u, p);
      s = p;
    }
  };
  const clearMask = () => {
    if (!tex) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, tex.acc.f);
    gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]);
  };

  /* Draws one layer. Item coordinates are CSS pixels in the viewport. */
  function layer(
    items: GlassItem[],
    st: Frame,
    { pre = false, exact = false }: { pre?: boolean; exact?: boolean } = {},
  ) {
    // pre: the backdrop was copied before text was drawn, because the lens refracts text itself
    // The mask holds the glass in red, and glass and shadow together in alpha. A shadow is lifted
    // without what is below it, because the canvas does not know the pictures that the page draws.
    // exact: red holds the shadow too, so the backdrop can be taken out again
    if (!items.length || !tex) return;
    const near = around(boxOf(items, REACH));
    if (!pre) blit(tex.acc, tex.src, near);
    pyramid(tex, near);
    const u = use(P.glass, tex.acc);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    bind(0, tex.src.t, u.uA);
    bind(1, tex.p1.t, u.uB1);
    bind(2, tex.p2.t, u.uB2);
    bind(3, tex.p3.t, u.uB3);
    bind(4, texT, u.uTx);
    gl.uniform1f(u.uHasTx, pre ? 1 : 0);
    gl.uniform1f(u.uMode, exact ? 1 : 0);
    gl.uniform1f(u.uD, D);
    gl.uniform1f(u.uDark, st.dark ? 1 : 0);
    gl.uniform2f(u.uPtr, st.px * D, (st.py + OV) * D);
    gl.uniform2f(u.uLd, st.lx, st.ly);
    const S = new Float32Array(12),
      R = new Float32Array(3);
    for (const g of items) {
      let x0 = 1e9,
        y0 = 1e9,
        x1 = -1e9,
        y1 = -1e9;
      g.s.forEach((s, i) => {
        const [x, y, w, h, r] = s;
        S.set(
          [
            (x + w / 2) * D,
            (y + OV + h / 2) * D,
            Math.max(w / 2, 0.5) * D,
            Math.max(h / 2, 0.5) * D,
          ],
          i * 4,
        );
        R[i] = r * D;
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x + w);
        y1 = Math.max(y1, y + h);
      });
      const sb = g.shB || 20,
        m = (g.sh ? sb * 1.6 : 2) + (g.k || 0) * 0.3;
      x0 -= m;
      y0 -= m;
      x1 += m;
      y1 += m;
      if (g.clip) {
        const [x, y, w, h] = g.clip;
        x0 = Math.max(x0, x);
        y0 = Math.max(y0, y);
        x1 = Math.min(x1, x + w);
        y1 = Math.min(y1, y + h);
        if (x1 <= x0 || y1 <= y0) continue;
      }
      if (y1 < -OV || y0 > H + OV) continue;
      const f = (k: Uniform, v: number) => gl.uniform1f(u[k], v);
      gl.uniform1i(u.uN, g.s.length);
      gl.uniform4fv(u.uS, S);
      gl.uniform1fv(u.uRd, R);
      f('uK', (g.k || 0) * D);
      gl.uniform4fv(u.uTint, g.tint);
      f('uAd', g.ad || 0);
      f('uFrost', g.frost || 0);
      f('uBz', (g.bz || 12) * D);
      f('uH', (g.h || 10) * D);
      f('uBase', (g.base || 0) * D);
      f('uCh', g.ch || 0);
      f('uMag', g.mag || 0);
      f('uSh', g.sh || 0);
      f('uShB', sb * D);
      f('uRim', g.rim ?? 0.8);
      f('uIn', g.inset ? 1 : 0);
      f('uOp', g.op ?? 1);
      f('uGlow', g.glow || 0);
      f('uSat', g.sat ?? 1.25);
      if (g.lq) gl.uniform4f(u.uLq, g.lq.x * D, g.lq.s * D, g.lq.p, 1);
      else gl.uniform4f(u.uLq, 0, 0, 0, 0);
      if (g.lq) gl.uniform3fv(u.uLqC, g.lq.c);
      quad(
        u,
        Math.max(0, x0 * D),
        Math.max(0, (y0 + OV) * D),
        Math.min(cw, x1 * D),
        Math.min(ch, (y1 + OV) * D),
      );
    }
  }

  /* Paints the DOM text and icons inside the boxes into a texture, so glass can refract them. */
  interface Line {
    t: string;
    i: number;
  }
  const lineCache = new WeakMap<Text, { key: string; l: Line[] }>();
  const lines = (n: Text, r: DOMRect) => {
    const key = Math.round(r.width) + 'x' + Math.round(r.height) + n.data;
    const c = lineCache.get(n);
    if (c && c.key === key) return c.l;
    rg.selectNodeContents(n);
    const rs = [...rg.getClientRects()].filter((q) => q.width > 0.5);
    let l: Line[] = [];
    if (rs.length < 2) l = [{ t: n.data.trim(), i: 0 }];
    else {
      let cur = '',
        y: number | null = null,
        s = 0;
      for (let i = 0; i < n.length; i++) {
        rg.setStart(n, i);
        rg.setEnd(n, i + 1);
        const q = rg.getClientRects()[0];
        if (!q || q.width < 0.01) {
          cur += n.data[i];
          continue;
        }
        if (y != null && Math.abs(q.top - y) > 4) {
          l.push({ t: cur.trim(), i: s });
          cur = '';
          s = i;
        }
        if (!cur.trim()) s = i;
        y = q.top;
        cur += n.data[i];
      }
      l.push({ t: cur.trim(), i: s });
    }
    lineCache.set(n, { key, l });
    return l;
  };
  const opac = (start: Element, root: HTMLElement) => {
    let e: Element | null = start;
    let o = 1;
    while (e && e !== root.parentNode) {
      o *= +getComputedStyle(e).opacity;
      if (o < 0.01) return 0;
      e = e.parentElement;
    }
    return o;
  };
  function text(root: HTMLElement | undefined, boxes: Box[], name: keyof typeof painted) {
    if (!tex || !root) return;
    const surface = painted[name];
    texT = surface.t;
    // What to paint, and a key that changes when it would look different
    const jobs: (() => void)[] = [];
    const key: (string | number)[] = [];
    const hit = (r: DOMRect) =>
      r.width > 0 &&
      boxes.some((b) => r.left < b[2] && r.right > b[0] && r.top < b[3] && r.bottom > b[1]);
    // A row without a size of its own says nothing about what is in it.
    const away = (r: DOMRect) => r.width > 0 && r.height > 0 && !hit(r);
    const skipped = (e: Element) =>
      e.tagName === 'SCRIPT' ||
      // What is only hidden, such as by `Activity`, can be large, and none of it can be seen.
      (e instanceof HTMLElement && e.style.display === 'none') ||
      // What is folded away has a place all the same as soon as someone asks for it.
      (e.parentElement?.tagName === 'DETAILS' && !e.checkVisibility()) ||
      // A long text has thousands of parts, and only a few of them stand behind the glass.
      (e.parentElement?.hasAttribute('data-long') && !hit(e.getBoundingClientRect())) ||
      (root === mainRoot && (e.tagName === 'DIALOG' || e.hasAttribute('data-notext'))) ||
      // An icon is painted as a whole.
      e.parentElement?.classList.contains('t-icon') ||
      // A long list has hundreds of rows, and only those near the glass matter. The boxes reach far
      // enough beyond it for what stands out of its row.
      (e.tagName === 'LI' && away(e.getBoundingClientRect()));
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: (node) => {
        const empty = node instanceof Element ? skipped(node) : !(node as Text).data.trim();
        return empty ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      },
    });
    let n: Node | null;
    while ((n = w.nextNode())) {
      if (n instanceof Element) {
        if (n.classList.contains('t-icon') && n.tagName === 'svg') {
          const r = n.getBoundingClientRect();
          if (!hit(r)) continue;
          const cs = getComputedStyle(n),
            o = opac(n, root);
          if (!o || cs.visibility === 'hidden') continue;
          const { color, rotate, strokeWidth, transform, width } = cs;
          const onGlass = /inline/.test(cs.getPropertyValue('--t-on-glass'));
          const paths = [...n.querySelectorAll('path')].flatMap((p) => {
            const part = p.closest('.t-gloss') ? p : undefined;
            if (part && !onGlass) return [];
            const { fill, opacity, strokeDasharray, strokeDashoffset } = getComputedStyle(p);
            if (opacity === '0') return [];
            const d = p.getAttribute('d') ?? '';
            return [{ d, fill, part, strokeDasharray, strokeDashoffset }];
          });
          key.push(o, r.left, r.top, r.width, color, rotate, strokeWidth, transform, width);
          for (const p of paths) key.push(p.d, p.fill, p.strokeDasharray, p.strokeDashoffset);
          jobs.push(() => {
            tc.save();
            tc.globalAlpha = o;
            const m = new DOMMatrix(transform === 'none' ? undefined : transform);
            if (rotate !== 'none') m.rotateSelf(parseFloat(rotate));
            tc.translate(r.left + r.width / 2, r.top + r.height / 2);
            tc.transform(m.a, m.b, m.c, m.d, 0, 0);
            tc.scale(parseFloat(width) / 24, parseFloat(width) / 24);
            tc.translate(-12, -12);
            tc.strokeStyle = color;
            tc.lineWidth = parseFloat(strokeWidth);
            tc.lineCap = tc.lineJoin = 'round';
            for (const p of paths) {
              if (p.part) {
                paintGloss(tc, p.part);
                continue;
              }
              if (p.fill !== 'none') {
                tc.fillStyle = p.fill;
                tc.fill(new Path2D(p.d));
                continue;
              }
              tc.setLineDash(
                p.strokeDasharray === 'none'
                  ? []
                  : p.strokeDasharray.split(/[, ]+/).map(parseFloat),
              );
              tc.lineDashOffset = parseFloat(p.strokeDashoffset) || 0;
              tc.stroke(new Path2D(p.d));
            }
            tc.restore();
          });
        } else if (n instanceof HTMLInputElement && /text|email|search|tel|url/.test(n.type)) {
          const r = n.getBoundingClientRect();
          if (!hit(r)) continue;
          const cs = getComputedStyle(n);
          const { color, paddingLeft, paddingTop } = cs;
          const { value } = n;
          const font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
          key.push(value, font, color, r.left, r.top, r.height, paddingLeft, paddingTop);
          jobs.push(() => {
            tc.globalAlpha = 1;
            tc.fillStyle = color;
            tc.font = font;
            tc.letterSpacing = '0px';
            tc.textBaseline = 'middle';
            tc.fillText(
              value,
              r.left + parseFloat(paddingLeft),
              r.top + (r.height + parseFloat(paddingTop)) / 2,
            );
          });
        }
        continue;
      }
      const node = n as Text;
      const e = node.parentElement;
      if (!e || !hit(e.getBoundingClientRect())) continue;
      const cs = getComputedStyle(e);
      if (cs.visibility === 'hidden') continue;
      const o = opac(e, root);
      if (!o) continue;
      rg.selectNodeContents(node);
      const nr = rg.getBoundingClientRect();
      const { color } = cs;
      const font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const spacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
      key.push(o, color, font, spacing);
      for (const l of lines(node, nr)) {
        if (!l.t) continue;
        const i = Math.min(l.i, node.length - 1);
        rg.setStart(node, i);
        rg.setEnd(node, i + 1);
        const q = rg.getClientRects()[0] || nr;
        key.push(l.t, q.left, q.top, q.height);
        jobs.push(() => {
          tc.globalAlpha = o;
          tc.fillStyle = color;
          tc.font = font;
          tc.textBaseline = 'alphabetic';
          tc.letterSpacing = spacing;
          const m = tc.measureText(l.t);
          tc.fillText(
            l.t,
            q.left,
            q.top +
              (q.height - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)) / 2 +
              m.fontBoundingBoxAscent,
          );
        });
      }
    }
    // A scene moves all the time, but the text above it seldom does.
    const now = `${fonts} ${boxes.join()} ${key.join()}`;
    if (now !== surface.key) {
      surface.key = now;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texT);
      if (surface.w !== cw || surface.h !== ch) {
        [surface.w, surface.h] = [cw, ch];
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, cw, ch, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      }
      // Only the text near the glass goes to the graphics card. The whole screen would take longer
      // than one frame has.
      for (const [x, y, X, Y] of around(boxes)) {
        tcv.width = X - x;
        tcv.height = Y - y;
        tc.setTransform(D, 0, 0, D, -x, OV * D - y);
        for (const job of jobs) job();
        gl.texSubImage2D(gl.TEXTURE_2D, 0, x, ch - Y, gl.RGBA, gl.UNSIGNED_BYTE, tcv);
      }
    }
    if (!jobs.length) return;
    const u = use(P.copy, tex.acc);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    bind(0, texT, u.uA);
    // Lifting leaves the mask of this target bound here, and drawing to it would be a feedback loop.
    bind(1, texT, u.uM);
    gl.uniform1f(u.uMode, 1);
    for (const b of boxes)
      quad(
        u,
        Math.max(0, b[0] * D),
        Math.max(0, (b[1] + OV) * D),
        Math.min(cw, b[2] * D),
        Math.min(ch, (b[3] + OV) * D),
      );
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  }
  const boxOf = (its: GlassItem[], m = 70) =>
    its
      .map((g): Box => {
        let b: Box = [1e9, 1e9, -1e9, -1e9];
        g.s.forEach(
          ([x, y, w, h]) =>
            (b = [
              Math.min(b[0], x),
              Math.min(b[1], y),
              Math.max(b[2], x + w),
              Math.max(b[3], y + h),
            ]),
        );
        if (g.clip) {
          const [x, y, w, h] = g.clip;
          b = [Math.max(b[0], x), Math.max(b[1], y), Math.min(b[2], x + w), Math.min(b[3], y + h)];
        }
        return [
          Math.floor(b[0] - m),
          Math.floor(b[1] - m),
          Math.ceil(b[2] + m),
          Math.ceil(b[3] + m),
        ];
      })
      .filter((b) => b[3] > -OV && b[1] < H + OV);
  const meet = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  /* Merge overlapping boxes first, so translucent edges are not composited twice. */
  const merge = (boxes: Box[]) => {
    const bs = boxes.map((b): Box => [...b]);
    for (let i = 0; i < bs.length; i++)
      for (let j = i + 1; j < bs.length; j++) {
        const a = bs[i]!,
          b = bs[j]!;
        if (meet(a, b)) {
          bs[i] = [
            Math.min(a[0], b[0]),
            Math.min(a[1], b[1]),
            Math.max(a[2], b[2]),
            Math.max(a[3], b[3]),
          ];
          bs.splice(j, 1);
          i = -1;
          break;
        }
      }
    return bs;
  };
  function lift(ctx: CanvasRenderingContext2D, boxes: Box[], fixed: boolean) {
    // Copy raised glass and its mask to a 2D canvas that sits above DOM text
    if (!boxes.length || !tex?.acc.m) return;
    const u = use(P.copy, null);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    bind(0, tex.acc.t, u.uA);
    bind(1, tex.acc.m, u.uM);
    gl.uniform1f(u.uMode, 2);
    const oy = fixed ? OV : 0;
    const px = merge(boxes)
      .map((b): Box => {
        const x = Math.max(0, Math.floor(b[0] * D)),
          y = Math.max(fixed ? OV * D : 0, Math.floor((b[1] + OV) * D)),
          X = Math.min(cw, Math.ceil(b[2] * D)),
          Y = Math.min(ch, Math.ceil((b[3] + OV) * D));
        return [x, y, X - x, Y - y];
      })
      .filter((b) => b[2] > 0 && b[3] > 0);
    for (const [x, y, w, h] of px) quad(u, x, y, x + w, y + h);
    for (const [x, y, w, h] of px) ctx.drawImage(cv, x, y, w, h, x, y - oy * D, w, h);
  }

  /** Runs a scene for the first time, then its own calls, and puts back the state we count on. */
  function lend(own: Scene, use?: () => void) {
    if (broken.has(own)) return;
    unpack(false);
    try {
      if (!started.has(own)) own.start(gl);
      started.add(own);
      use?.();
    } catch (error) {
      // One scene must not take the glass of the page with it. After a lost context it may try again.
      if (!gl.isContextLost()) {
        broken.add(own);
        console.warn(error);
      }
    }
    unpack(true);
    gl.bindVertexArray(vao);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.SCISSOR_TEST);
    gl.depthMask(true);
  }
  /** Lets the app draw into the backdrop, or right onto the page. */
  function scene({ scene: own, box }: Frame['scenes'][number], onto: Target | null) {
    const height = Math.round(box.height * D);
    lend(own, () =>
      own.draw(gl, {
        framebuffer: onto && onto.f,
        viewport: [
          Math.round(box.left * D),
          ch - Math.round((box.top + OV) * D) - height,
          Math.round(box.width * D),
          height,
        ],
        ratio: D,
        behind: strain!.behind,
      }),
    );
  }

  function render(f: Frame) {
    if (!ok || !tex) return;
    mainRoot = f.main;
    const vis = (its: GlassItem[]) =>
      its.filter((g) => g.s.some(([, y, , h]) => y + h > -OV && y < H + OV));
    const L = vis(f.lenses),
      M = f.menus,
      K = f.dock;
    const raised = [L, M, K, f.sheet].flatMap((items) => boxOf(items, REACH));
    const glass = f.panels.length + f.controls.length > 0;
    // Over a photo the canvas often holds only the toolbar. Then only its surroundings are drawn.
    const part = f.photo && !glass && !f.scrim ? around(raised) : undefined;
    // Behind a sheet the page stands still, and the frame before left its picture with all glass here.
    // Only the small waves in a progress bar go on, and nobody sees those below the sheet.
    const asleep =
      f.scrim > 0 && !f.scenes.length
        ? `${f.scroll} ${lookOf(f, (key, value: unknown) => (key === 'p' ? undefined : value))}`
        : '';
    const sleeps = asleep !== '' && asleep === sleeping;
    sleeping = asleep;
    if (sleeps) {
      // Nothing to draw.
    } else if (f.scenes.length) {
      // Scenes change all the time, so they are drawn in place. A still backdrop is kept instead.
      const key = f.photo || L.length || M.length || f.sheet.length || f.scrim ? '' : lookOf(f);
      const same = key !== '' && key === look;
      look = key;
      if (same && reused < (f.calm ? LAG.calm : LAG.touched)) {
        reused++;
        return again(f);
      }
      backdrop(f, tex.acc);
      f.scenes.forEach((item) => scene(item, tex!.acc));
      gl.bindFramebuffer(gl.FRAMEBUFFER, tex.acc.f);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      dirtyBack = true;
    } else {
      if (dirtyBack || (img && f.scroll !== shadedAt)) {
        backdrop(f, tex.back, part);
        dirtyBack = part !== undefined;
      }
      blit(tex.back, tex.acc, part);
    }
    // What is behind the glass is kept, so the glass can be taken out and used again.
    const reusable = f.scenes.length > 0 && !f.photo;
    const near = reusable ? around(boxOf([...f.panels, ...f.controls], REACH)) : [];
    if (reusable) blit(tex.acc, tex.back, near);
    const alone = glass && (f.photo || reusable);
    if (alone && !sleeps) clearMask();
    // Every layer blurs what is below it, which costs the most. Glass that lies apart shares one.
    const above = boxOf(f.controls, 0);
    const apart = !boxOf(f.panels, REACH).some((b) => above.some((c) => meet(b, c)));
    const layers = apart ? [[...f.panels, ...f.controls]] : [f.panels, f.controls];
    if (!sleeps) for (const items of layers) layer(items, f, { exact: alone });
    if (alone && !sleeps) {
      clear ??= target(cw, ch);
      takeOut(clear, f.photo ? [[0, 0, cw, ch]] : near);
    }
    keptAt = near;
    reused = 0;
    const all = [...boxOf(L), ...boxOf(M), ...boxOf(K), ...boxOf(f.sheet)];
    // An empty canvas over the whole page still costs the browser a layer, so it is taken away.
    c1.clearRect(0, 0, cw, ch);
    c2.clearRect(0, 0, cw, top2.height);
    show(top1, L.length > 0 || M.length > 0);
    show(top2, K.length > 0 || f.scrim > 0 || f.sheet.length > 0);
    // Raised glass goes to the canvases above the text. The one below gets its own picture back.
    const kept = f.scrim > 0 ? undefined : around(raised);
    blit(tex.acc, tex.base, kept);
    // The canvas has no picture of a card that the page draws, so it gets one below raised glass.
    // The page shows the picture from before, or the shadow of the card would double around the glass.
    layer(
      f.plain.flatMap((item) => {
        const [x, y, width, height] = item.s[0]!;
        const over = raised.filter(
          (b) => x < b[2] && x + width > b[0] && y < b[3] && y + height > b[1],
        );
        if (!over.length) return [];
        const left = Math.min(...over.map((b) => b[0]));
        const top = Math.min(...over.map((b) => b[1]));
        const right = Math.max(...over.map((b) => b[2]));
        const bottom = Math.max(...over.map((b) => b[3]));
        return [{ ...item, clip: [left, top, right - left, bottom - top, 0] as Shape }];
      }),
      f,
    );
    if (L.length) blit(tex.acc, tex.src, around(boxOf(L, REACH)));
    if (all.length) text(f.main, merge(all), 'main');
    if (L.length || M.length) {
      clearMask();
      layer(L, f, { pre: true });
      layer(M, f);
      if (M.length) {
        layer(f.menuHl, f);
        text(f.menuRoot, merge(boxOf(M, 4)), 'menu');
      }
      lift(c1, [...boxOf(L, 34), ...boxOf(M, 60)], false);
    }
    if (K.length) {
      clearMask();
      layer(K, f);
      blit(tex.acc, tex.src, around(boxOf(K, REACH)));
      text(f.dockRoot, merge(boxOf(K, 4)), 'dock');
      layer(f.dockLens, f, { pre: true });
      lift(c2, boxOf(K, 60), true);
    }
    if (f.scrim > 0) {
      c2.fillStyle = `rgba(6,6,10,${f.scrim})`;
      c2.fillRect(0, 0, cw, top2.height);
      const u = use(P.copy, tex.acc);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      bind(0, tex.base.t, u.uA);
      bind(1, tex.base.t, u.uM);
      gl.uniform1f(u.uMode, 3);
      gl.uniform1f(u.uDimA, f.scrim);
      quad(u, 0, 0, cw, ch);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    }
    if (f.sheet.length) {
      clearMask();
      layer(f.sheet, f);
      layer(f.sheetCtl, f);
      layer(f.sheetLens, f);
      lift(c2, boxOf(f.sheet, 60), true);
    }
    if (f.sheetBody) sheetBody(f, f.sheetBody);
    blit(tex.base, tex.acc, kept);
    present(f, glass);
  }
  /** Copies the glass without the picture behind it, which was kept in `back` before it was drawn. */
  function takeOut(onto: Target | null, boxes: Box[]) {
    const u = use(P.copy, onto);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    bind(0, tex!.acc.t, u.uA);
    bind(1, tex!.acc.m!, u.uM);
    bind(2, tex!.back.t, u.uB1);
    gl.uniform1f(u.uMode, 4);
    for (const box of boxes) quad(u, ...box);
  }
  /** Where the scrolling part of each sheet was in the frame before. */
  const bodyAt = new WeakMap<HTMLElement, number>();
  /**
   * The browser scrolls words at once, and a frame drawn for them comes later. So the glass in the
   * part of a sheet that scrolls lies on a canvas among the words, and both move as one.
   */
  function sheetBody(f: Frame, { holder, canvas, box, scroll, controls, lenses }: SheetBody) {
    if (!tex) return;
    // In a fast scroll the words can be far ahead of the next frame, so more is drawn on that side.
    const speed = scroll - (bodyAt.get(holder) ?? scroll);
    bodyAt.set(holder, scroll);
    const most = OV - 20 + (speed > 0 ? box.top : H - box.bottom);
    const ahead =
      Math.abs(speed) < 12 ? 0 : (Math.sign(speed) * Math.round(Math.max(0, most) * D)) / D;
    const move = ([x, y, w, h, r]: Shape): Shape => [x, y - ahead, w, h, r];
    const moved = (items: GlassItem[]) =>
      items.map((item) => ({
        ...item,
        s: item.s.map(move),
        ...(item.clip && { clip: move(item.clip) }),
      }));
    const [below, above] = [moved(controls), moved(lenses)];
    const lit = { ...f, py: f.py - ahead };
    // What comes into view next is drawn already, and has to look as if the sheet went on below it.
    const surface = f.sheet[0];
    if (surface && f.scrim > 0) {
      const [x, y, w, h, r] = surface.s[0]!;
      const beyond = (top: number, bottom: number): GlassItem => ({
        ...surface,
        s: [[x - REACH, -2 * OV, w + 2 * REACH, H + 4 * OV, 0]],
        clip: [x, top, w, bottom - top, 0],
        sh: 0,
        rim: 0,
      });
      layer([beyond(-OV, y + r), beyond(y + h - r, H + OV)], f);
    }
    const near = around(boxOf([...below, ...above], REACH));
    blit(tex.acc, tex.back, near);
    dirtyBack = true;
    clearMask();
    layer(below, lit, { exact: true });
    layer(above, lit, { exact: true });
    // The sheet immediately copies the result into its own canvas. Draw there
    // through the default framebuffer without an intermediate texture pass.
    takeOut(null, near);

    const x = Math.max(0, Math.floor(box.left * D));
    const width = Math.min(cw, Math.ceil(box.right * D)) - x;
    if (width <= 0) return;
    if (canvas.width !== width || canvas.height !== ch) {
      canvas.width = width;
      canvas.height = ch;
      canvas.style.width = width / D + 'px';
      canvas.style.height = ch / D + 'px';
    }
    // Its pixels lie on those of the screen, wherever the sheet and the words are.
    const from = holder.getBoundingClientRect();
    canvas.style.transform = `translate(${x / D - from.left}px,${ahead - OV - from.top}px)`;
    const context = canvas.getContext('2d')!;
    context.clearRect(0, 0, width, ch);
    context.drawImage(cv, -x, 0);
  }
  const show = ({ style }: HTMLCanvasElement, used: boolean) => {
    const display = used ? '' : 'none';
    if (style.display !== display) style.display = display;
  };
  /** Paints what is behind everything: the page color or the photo. */
  function backdrop(f: Frame, onto: Target | null, part?: Box[]) {
    const u = use(P.back, onto);
    if (onto?.m) gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
    gl.disable(gl.BLEND);
    gl.uniform3fv(u.uPage, page);
    bind(0, imgT, u.uImg);
    gl.uniform3fv(u.uNight, night);
    gl.uniform1f(u.uDusk, dusk(f.scroll, innerHeight, shade.still));
    gl.uniform3f(u.uShade, (shade.from + OV) * D, H * 0.3 * D, OV * D);
    gl.uniform1f(u.uStrength, shade.strength);
    shadedAt = f.scroll;
    gl.uniform2f(u.uImgS, img?.width ?? 0, img?.height ?? 0);
    for (const box of part ?? [[0, 0, cw, ch] as Box]) quad(u, ...box);
  }
  /** Changes when the glass itself would look different, whatever moves behind it. */
  const lookOf = (f: Frame, pick?: (key: string, value: unknown) => unknown) => {
    const items = [f.panels, f.controls, f.dock, f.dockLens];
    // The pointer shows in glass that is lit by it. The light from the side changes slowly.
    const pointed = items.some((list) => list.some((item) => item.glow));
    const at = pointed ? [f.px, f.py] : [];
    return JSON.stringify([f.dark, page, f.lx.toFixed(1), f.ly.toFixed(1), at, items], pick);
  };
  let look = '';
  /** What the page behind an open sheet looked like in the frame before. Empty: it has to be drawn. */
  let sleeping = '';
  /** How many frames the glass has kept its picture. */
  let reused = Infinity;
  /** Where that picture is, in device pixels. */
  let keptAt: Box[] = [];
  /** Draws the scenes right onto the page, with the glass from an earlier frame over them. */
  function again(f: Frame) {
    backdrop(f, null);
    for (const item of f.scenes) scene(item, null);
    if (clear && keptAt.length) {
      const u = use(P.copy, null);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      bind(0, clear.t, u.uA);
      bind(1, clear.t, u.uM);
      gl.uniform1f(u.uMode, 1);
      for (const box of keptAt) quad(u, ...box);
    }
    place(f);
  }
  function present(f: Frame, glass: boolean) {
    if (!tex) return;
    const u = use(P.copy, null);
    gl.disable(gl.BLEND);
    bind(0, (f.photo && clear ? clear : tex.acc).t, u.uA);
    // The mask belongs to the same target, so nothing else may be bound in its place.
    bind(1, tex.src.t, u.uM);
    gl.uniform1f(u.uMode, f.photo ? 1 : 0);
    if (glass || !f.photo) quad(u, 0, 0, cw, ch);
    else {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    place(f);
  }
  /** Moves the canvases to where the page is now. */
  function place(f: Frame) {
    // While a scene fills the screen the canvases stay with the screen, or it would shake on scroll.
    const still = f.scenes.some((item) => item.pinned);
    const y = `translate3d(0,${(still ? 0 : f.scroll) - OV}px,0)`;
    for (const canvas of [cv, top1]) {
      if (pinned !== still) canvas.style.position = still ? 'fixed' : '';
      canvas.style.transform = y;
    }
    pinned = still;
  }
  return {
    init,
    destroy,
    size,
    render,
    OV,
    /** `dark` is the page color of the dark scheme, which shades a photo in both. */
    page(color: Rgb, dark: Rgb) {
      page = color;
      night = dark;
      dirtyBack = true;
      sleeping = '';
    },
    /** What the glass refracts in place of the page color. The page itself shows the photo. */
    photo(b: HTMLCanvasElement | null, next: PhotoShade) {
      dirtyBack = true;
      sleeping = '';
      shade = next;
      if (b === img) return;
      img = b;
      if (!b) return;
      const small = document.createElement('canvas');
      small.width = Math.min(PHOTO_WIDTH, b.width);
      small.height = Math.max(1, Math.round((small.width * b.height) / b.width));
      small.getContext('2d')!.drawImage(b, 0, 0, small.width, small.height);
      gl.bindTexture(gl.TEXTURE_2D, imgT);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, small);
    },
    /** Starts a scene before it is on the screen, so that scrolling to it does not wait. */
    warm(own: Scene) {
      if (ok && !started.has(own)) lend(own);
    },
    /** A font arrived, so painted text looks different now. */
    fontsChanged() {
      fonts++;
    },
    lower() {
      // The toolbar's words are part of the picture, so they must not get blurred.
      const least = Math.min(devicePixelRatio || 1, 1.5);
      if (ok && D * 0.8 >= least) {
        quality *= 0.8;
        size();
        return true;
      }
      return false;
    },
    /** Call it at the end of a frame that something moves in. */
    measure() {
      if (ok) strain!.measure();
    },
    /** Whether the graphics chip falls behind. */
    get behind() {
      return strain?.behind ?? false;
    },
    get ok() {
      return ok;
    },
  };
})();
