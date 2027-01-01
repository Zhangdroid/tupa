/// The program of `packages/design/scenes/src/renderer.ts` in Metal. Keep the two alike. It is compiled when
/// the app starts, which takes a few milliseconds and needs no Metal toolchain to build the app.
let shaderSource = """
  #include <metal_stdlib>
  using namespace metal;

  struct Uniforms {
    float4 view, frame, place, quiet;
    float4 deep, mid, pale, ember, glow;
    float2 page;
    float morph, time, gathered, wide, scale, grain;
    float parting, ground;
    int columns, rows;
  };
  struct Pass { int stride; float base; };
  /// The fragment stage cannot read `point_size`, so `width` carries the same number to it.
  struct Grain { float4 position [[position]]; float size [[point_size]]; float width; float4 color; };

  static float3 flow(float3 q, float t) {
    return float3(sin(q.y*2.7+q.z*1.9+t*.35), sin(q.z*2.3+q.x*3.1-t*.28), sin(q.x*2.9+q.y*2.1+t*.31));
  }
  static float3 seen(float3 p, float4 view) {
    float c = cos(view.x), s = sin(view.x);
    p = float3(c*p.x+s*p.z, p.y-view.w, -s*p.x+c*p.z);
    c = cos(view.y); s = sin(view.y);
    p = float3(p.x, c*p.y-s*p.z, s*p.y+c*p.z);
    p.z -= view.z;
    return p;
  }
  static float eased(float x) { x = clamp(x,0.,1.); return x*x*x*(x*(x*6.-15.)+10.); }

  /// The shift of the grid at a point of the page, from 0 to 1.
  static float2 moved(float2 at, constant Uniforms &u, const device float2 *field) {
    int2 last = int2(u.columns, u.rows)-1;
    float2 cell = clamp(at*float2(last+1)-.5, float2(0.), float2(last));
    int2 a = int2(cell), b = min(a+1, last);
    float2 f = cell-float2(a);
    return mix(mix(field[a.y*u.columns+a.x], field[a.y*u.columns+b.x], f.x),
               mix(field[b.y*u.columns+a.x], field[b.y*u.columns+b.x], f.x), f.y);
  }

  vertex Grain grain_vertex(uint index [[vertex_id]], constant Uniforms &u [[buffer(0)]],
      constant Pass &pass [[buffer(1)]], const device float4 *posA [[buffer(2)]],
      const device float4 *posB [[buffer(3)]], const device float4 *lookA [[buffer(4)]],
      const device float4 *lookB [[buffer(5)]], const device float2 *field [[buffer(6)]]) {
    uint id = index*uint(pass.stride);
    bool base = pass.base > .5;
    float4 a = posA[id], b = posB[id], la = lookA[id], lb = lookB[id];
    float r = a.w;
    float3 rand = fract(float3(r*91.7, r*517.3, r*1733.1));
    float order = .5+.24*a.x-.2*a.y+.16*(rand.x-.5);
    float t = eased(u.morph*2.1-1.1*clamp(order,0.,1.)), m = 4.*t*(1.-t);
    float3 p = mix(a.xyz,b.xyz,t), n = flow(p*1.15+rand*.3, u.time);
    p += n*m*(.2+.2*rand.y)+(rand-.5)*m*.3;
    float g = eased(u.gathered*1.8-.8*rand.z);
    p = mix(normalize(rand-.5+.001)*(1.5+rand.x*2.)+n*.5, p, g);
    float4 look = t>.2+.6*rand.z ? lb : la;
    p += n*(.0015+.006*(1.-look.w));
    // The edge crumbles, and its grains drift out over the page.
    float reach = length(float3(p.x,p.y*.6,max(0.,p.z)*.8)), rim = smoothstep(.95,1.5,reach);
    float dust = step(.95,rand.z)*step(.78,reach), away = rand.x*rand.x*mix(.2+.8*rand.y,rand.x,dust);
    // A beam of light stays straight.
    float beam = step(.3,look.y)*step(look.w,.01), gone = max(dust, step(rand.y, rim*.92))*(1.-beam);
    float3 out = normalize(float3(p.x*1.1,p.y*.9,-.25)+(rand.yzx-.5)*float3(1.1,1.1,.5));
    p += gone*(out*away*(dust>.5?2.6:1.5)+n*(.02+.1*away));
    float3 e = seen(p, u.view);
    float still = (1.-smoothstep(0.,.22,m))*smoothstep(.93,1.,g);
    // A soft, slightly recessed base under solid surfaces hides the page between grains.
    if (base) e.z -= .022;
    float near = .04, far = 14.;
    float4 at = float4(e.x*u.frame.x, e.y*u.frame.y, (-far*e.z-far*near)/(far-near), -e.z);
    at.xy = at.xy*u.place.zw+u.place.xy*at.w;
    float2 px = (at.xy/at.w*float2(.5,-.5)+.5)*u.page;
    float pushed = 0., hush = 0.;
    // Text stays readable: grains thin out towards the quiet part of the page.
    if (u.quiet.z>0.) {
      float2 apart = max(max(u.quiet.xy-px, px-u.quiet.xy-u.quiet.zw), 0.);
      hush = step(length(apart)/150., rand.y*.9+.1);
    }
    // One lookup for each grain, however long the finger has been moving.
    if (u.parting>0.) {
      float2 shift = moved(px/u.page, u, field);
      float distance = length(shift), turn = rand.z*6.283;
      pushed = min(1., distance/u.parting);
      shift = shift*(.3+1.2*rand.x*rand.x)+float2(cos(turn),sin(turn))*distance*.45*rand.y;
      at.xy += shift/u.page*float2(2.,-2.)*at.w;
    }
    // The picture stands on the ground, so its lowest grains end there.
    float low = (.5-.5*at.y/at.w)*u.page.y;
    hush = max(hush, step(u.ground, low+rand.x*rand.x*9.));
    float spark = step(.975,rand.y)*(1.-look.y);
    float tone = clamp(look.x+spark*.22,0.,1.), warm = look.y;
    float3 cool = tone<.5 ? mix(u.deep.rgb,u.mid.rgb,smoothstep(0.,.5,tone))
                          : mix(u.mid.rgb,u.pale.rgb,(tone-.5)*2.);
    float3 c = mix(mix(cool,u.ember.rgb,smoothstep(.04,.42,warm)), u.glow.rgb, smoothstep(.45,.92,warm));
    float noise = base ? 0. : (rand.y-.5)*mix(.13,.08,smoothstep(.1,.6,warm));
    float size;
    if (base) size = 2.6*look.w*still*(1.-gone)*(1.-rim)*(1.-smoothstep(.15,.8,pushed))*(1.-hush);
    else size = max(.5,look.z)*(.72+.42*rand.x*rand.x)*u.grain*mix(1.,.86+.5*step(.93,rand.z),m)*g
        *mix(1.,.4+.35*rand.y*rand.y,gone*min(1.,away*4.))*mix(1.,.5,rim)*(1.-.2*pushed)*(1.-hush);
    size *= u.wide*u.scale*4.4/max(.3,-e.z)*sqrt(float(pass.stride)/(base?3.:1.));
    if (-e.z<.08||size<.05) at = float4(2.,2.,2.,1.);
    return { at, max(1.,size), max(1.,size), float4(c*(1.+noise), min(1.,size*size)) };
  }

  fragment float4 grain_fragment(Grain in [[stage_in]], float2 at [[point_coord]],
      constant Pass &pass [[buffer(1)]]) {
    // Smooth edges, and a grain smaller than a pixel fades instead of staying a hard dot.
    float a = in.color.a*clamp((.5-length(at-.5))*in.width+.5,0.,1.);
    if (a<mix(.04,.5,pass.base)) discard_fragment();
    // The base has no soft edge, or the page would shine through between two grains.
    a = max(a,pass.base);
    return float4(in.color.rgb*a,a);
  }
  """
