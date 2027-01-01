#if os(iOS)
  import MetalKit
  import SwiftUI

  /// The program of `packages/design/scenes/src/heap/picture.ts` in Metal. Keep the two alike.
  private let heapShader = """
    #include <metal_stdlib>
    using namespace metal;
    struct Uniforms {
      float4 deep, mid, pale, ember, glow, pointer;
      float2 page;
      float eye, middle, dpr, built, ground, top, sun, night, level, real, flow, lit, closed;
    };
    struct Pass { int stride; float base; };
    struct Grain { float4 position [[position]]; float size [[point_size]]; float width; float4 color; };

    static float3 shade(float tone, float warm, constant Uniforms &u) {
      float3 cool = tone<.5 ? mix(u.deep.rgb,u.mid.rgb,smoothstep(0.,.5,tone)) : mix(u.mid.rgb,u.pale.rgb,(tone-.5)*2.);
      return mix(mix(cool,u.ember.rgb,smoothstep(.04,.42,warm)), u.glow.rgb, smoothstep(.45,.92,warm));
    }
    vertex Grain heap_vertex(uint index [[vertex_id]], constant Uniforms &u [[buffer(0)]],
        constant Pass &pass [[buffer(1)]], const device float *grains [[buffer(2)]]) {
      const device float *g = grains+index*uint(pass.stride)*9;
      float4 P = float4(g[0],g[1],g[2],g[3]), L = float4(g[4],g[5],g[6],g[7]);
      float rank = g[8];
      bool base = pass.base > .5;
      float3 p = P.xyz, rand = fract(float3(P.w*91.7, P.w*517.3, P.w*1733.1));
      float tone = L.x+L.z*u.sun*.2-u.night*.05, size = L.y, warm = L.w*u.lit;
      if (rank >= 0.) {
        float f = u.flow>.00005 ? smoothstep(rank-u.flow, rank+u.flow*.02, u.level) : step(rank, u.level);
        if (base && f<1.) f = 0.;
        if (f <= 0.) {
          float away = rank-u.level;
          warm = (.34*exp(-away*22.)+.12*exp(-away*4.)*min(1.,u.level*30.))*u.lit;
          tone = .05+.06*rand.y;
        } else {
          // A new grain falls from the top of the arch onto the heap.
          float fall = 1.-f*f;
          p.x = mix(p.x, u.middle+(rand.x-.5)*46., fall*fall);
          p.y = mix(p.y, u.top+6.+34.*rand.z, fall);
          float below = clamp((u.level-rank)*9., 0., 1.);
          warm = mix(.74+.2*rand.y, .42+.26*rand.y, below);
          // What is only tried out is paler than what is really there.
          if (rank > u.real) warm = .8+.18*rand.y;
          warm = min(1., warm+step(.985,rand.z)*.15)*u.lit;
          tone = mix(.5+.25*rand.y, tone, u.lit);
          size *= 1.12;
        }
        if (base) { tone = mix(.4, .06, f<=0. ? 1. : u.lit); if (f<=0.) warm *= .8; }
      }
      // The arch grows from the ground.
      float order = clamp((u.ground-P.y)/(u.ground-u.top), 0., 1.);
      float grown = clamp(u.built*1.9-order*.75-rand.x*.15, 0., 1.); grown = 1.-pow(1.-grown,3.);
      p.y = mix(u.ground-rand.y*16.*grown, p.y, grown); p.x += (rand.z-.5)*90.*(1.-grown)*(1.-grown);
      if (u.pointer.z > 0.) {
        float2 d = p.xy-u.pointer.xy; float near = exp(-dot(d,d)/1700.)*u.pointer.z;
        p.xy += normalize(d+.001)*near*19.*(.25+rand.x*rand.x)*(base ? 0. : 1.);
        // No grain lies below the ground.
        p.y = min(p.y, max(P.y, u.ground));
      }
      // What lies deeper moves less. Everything meets on the ground.
      float s = 1400./(1400.-p.z); float2 from = float2(u.eye,u.ground), at = from+(p.xy-from)*s;
      Grain out;
      // Depth runs from 0 to 1 here, and from -1 to 1 in WebGL.
      out.position = float4(at/u.page*float2(2.,-2.)+float2(-1.,1.), .75-p.z*.001+pass.base*.006, 1.);
      float noise = base ? 0. : (rand.y-.5)*mix(.16,.08,smoothstep(.1,.6,warm));
      float glint = base ? 0. : step(.975,rand.y)*(1.-warm)*.22*smoothstep(.12,.5,tone);
      // A base under the grains closes the surface. The loose rim has none.
      float w = (base ? (L.y<.77?0.:u.closed) : (.96+.56*rand.x*rand.x)*sqrt(float(pass.stride)))*size*u.dpr*step(.02,grown)*s;
      out.color = float4(shade(clamp(tone+glint,0.,1.),clamp(warm,0.,1.),u)*(1.+noise), min(1.,w*w));
      out.size = out.width = max(1.,w);
      if (w<.05) out.position = float4(2.,2.,2.,1.);
      return out;
    }
    fragment float4 heap_fragment(Grain in [[stage_in]], float2 at [[point_coord]],
        constant Pass &pass [[buffer(1)]]) {
      float a = in.color.a*clamp((.5-length(at-.5))*in.width+.5,0.,1.);
      if (a < mix(.04,.5,pass.base)) discard_fragment();
      a = max(a,pass.base);
      return float4(in.color.rgb*a,a);
    }
    """

  private struct Uniforms {
    var colors: (SIMD4<Float>, SIMD4<Float>, SIMD4<Float>, SIMD4<Float>, SIMD4<Float>)
    var pointer = SIMD4<Float>()
    var page = SIMD2<Float>()
    var eye: Float = 0
    var middle: Float = 0
    var dpr: Float = 0
    var built: Float = 0
    var ground: Float = 0
    var top: Float = 0
    var sun: Float = 0
    var night: Float = 0
    var level: Float = 0
    var real: Float = 0
    var flow: Float = 0
    var lit: Float = 0
    var closed: Float = 0
  }

  @MainActor private final class HeapPicture: Painting {
    private var plan: HeapPlan?
    private var wanted: HeapPlan?
    private var grains: (any MTLBuffer)?
    private var count = 0
    private var built = 0.0
    private var level = Glide()
    private var real = Glide()
    private var lit = Glide()
    private var flow = 0.0
    private var near = Glide()
    private var pointer = CGPoint.zero
    private var target = CGPoint.zero
    var onGrains: (Int) -> Void = { _ in }

    /// Places the grains for a new size. The old picture stays until the new one is ready.
    func layout(_ next: HeapPlan) {
      guard next != wanted, next.width > 0, next.height > 0 else { return }
      wanted = next
      Task {
        let heap = await Task.detached(priority: .userInitiated) { Heap(next) }.value
        guard next == wanted, let device = Easel.shared?.device else { return }
        grains = device.makeBuffer(
          bytes: heap.grains, length: heap.grains.count * 4, options: .storageModeShared)
        (plan, count) = (next, heap.grains.count / Heap.stride)
        onGrains(heap.inside)
        wake()
      }
    }

    func set(real: Double, shown: Double, isLit: Bool) {
      (self.real.to, level.to, lit.to) = (real, shown, isLit ? 1 : 0)
      wake()
    }

    /// Grains near this point move aside. Without a point they return.
    func part(at point: CGPoint?) {
      if UIAccessibility.isReduceMotionEnabled { return }
      near.to = point == nil ? 0 : 1
      if let point {
        target = point
        if near.now < 0.02 { pointer = point }
      }
      wake()
    }

    override func move(_ seconds: Double, isCalm: Bool) -> Bool {
      guard plan != nil else { return false }
      func share(_ speed: Double) -> Double { isCalm ? 1 : 1 - exp(-seconds * speed) }
      if built < 1 { built = isCalm ? 1 : min(1, built + seconds / 1.5) }
      var moves = built < 1
      // The heap comes once most of the arch stands.
      if built > 0.55 {
        let before = level.now
        for part in [\HeapPicture.level, \.real] {
          if self[keyPath: part].move(share(3.4), close: 0.00002) { moves = true }
        }
        if lit.move(share(5), close: 0.002) { moves = true }
        // The faster the heap grows, the more grains are in the air.
        let speed = isCalm ? 0 : max(0, (level.now - before) / seconds)
        flow += (min(0.3, speed * 0.42) - flow) * share(9)
        if flow < 0.00005 { flow = 0 } else { moves = true }
      }
      let (dx, dy) = (target.x - pointer.x, target.y - pointer.y)
      if near.move(share(9), close: 0.002) || (near.to > 0 && hypot(dx, dy) > 0.3) {
        pointer.x += dx * share(9)
        pointer.y += dy * share(9)
        moves = true
      }
      return moves
    }

    override func paint(_ encoder: any MTLRenderCommandEncoder, page: CGSize, scale: CGFloat) {
      guard let plan, let grains, let easel = Easel.shared,
        let pipeline = easel.pipeline("heap", in: heapShader, hasDepth: true)
      else { return }
      let colors = ScenePalette.of(dark: isDark).vectors
      var u = Uniforms(colors: (colors[0], colors[1], colors[2], colors[3], colors[4]))
      let now = Calendar.current.dateComponents([.hour, .minute], from: .now)
      let hour = Double(now.hour ?? 12) + Double(now.minute ?? 0) / 60
      u.pointer = [Float(pointer.x), Float(pointer.y), Float(near.now), 0]
      u.page = [Float(page.width), Float(page.height)]
      let look = (pointer.x / page.width - 0.5) * near.now
      u.eye = Float(page.width * (0.5 + look * 1.7))
      u.middle = Float(plan.x + plan.width / 2)
      u.dpr = Float(scale)
      u.built = Float(built)
      u.ground = Float(plan.y + plan.height)
      u.top = Float(plan.y)
      // The side in the sun changes from morning to evening.
      u.sun = Float(min(1, max(-1, (12.5 - hour) / 6)))
      u.night = isDark ? 1 : 0
      u.level = Float(level.now)
      u.real = Float(real.now)
      u.flow = Float(flow)
      u.lit = Float(lit.now)
      // The base needs larger grains where there are fewer.
      u.closed = Float(5.3 / plan.density.squareRoot())
      encoder.setRenderPipelineState(pipeline)
      encoder.setDepthStencilState(easel.depth)
      encoder.setVertexBytes(&u, length: MemoryLayout<Uniforms>.stride, index: 0)
      encoder.setVertexBuffer(grains, offset: 0, index: 2)
      for (stride, base) in [(Int32(3), Float(1)), (1, 0)] {
        var pass = (stride, base)
        encoder.setVertexBytes(&pass, length: 8, index: 1)
        encoder.setFragmentBytes(&pass, length: 8, index: 1)
        encoder.drawPrimitives(
          type: .point, vertexStart: 0, vertexCount: count / Int(stride))
      }
    }
  }

  /// A stone arch that holds a heap of light. Each grain in it is an equal share of the whole, so the
  /// picture is a true measure. Its frame is the opening of the arch and stands on the ground. The
  /// stone reaches a little beyond it on three sides. Say the numbers in words, for screen readers.
  public struct HeapView: View {
    let real: Double
    let shown: Double
    let isLit: Bool
    let onGrains: (Int) -> Void
    @State private var finger: CGPoint?

    /// `real` is the share that is taken, from 0 to 1, and `shown` what the heap shows while someone
    /// tries out more. Its light is off when nobody can reach what is kept there. `onGrains` receives
    /// how many grains fit into the arch.
    public init(
      _ real: Double, shown: Double? = nil, isLit: Bool = true,
      onGrains: @escaping (Int) -> Void = { _ in }
    ) {
      (self.real, self.shown, self.isLit) = (real, shown ?? real, isLit)
      self.onGrains = onGrains
    }

    public var body: some View {
      GeometryReader { area in
        let reach = HeapPlan.reach(area.size.width)
        let around = (reach.wall + reach.fade).rounded(.up)
        Stage(
          plan: HeapPlan(
            x: around, y: around, width: area.size.width, height: area.size.height),
          real: real, shown: shown, isLit: isLit,
          finger: finger.map { CGPoint(x: $0.x + around, y: $0.y + around) }, onGrains: onGrains
        )
        .frame(width: area.size.width + 2 * around, height: area.size.height + around)
        .offset(x: -around, y: -around)
      }
      .contentShape(.rect)
      .gesture(Touch { finger = $0 })
      .accessibilityHidden(true)
    }
  }

  /// Says where a finger is, and nothing once it has left. A `DragGesture` that starts at once would
  /// keep the page around the picture from scrolling.
  private struct Touch: UIGestureRecognizerRepresentable {
    let onMove: (CGPoint?) -> Void

    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
      func gestureRecognizer(
        _ recognizer: UIGestureRecognizer,
        shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer
      ) -> Bool { true }
    }
    func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator { Coordinator() }
    func makeUIGestureRecognizer(context: Context) -> UILongPressGestureRecognizer {
      let touch = UILongPressGestureRecognizer()
      touch.minimumPressDuration = 0
      touch.cancelsTouchesInView = false
      touch.delegate = context.coordinator
      return touch
    }
    func handleUIGestureRecognizerAction(
      _ recognizer: UILongPressGestureRecognizer, context: Context
    ) {
      switch recognizer.state {
      case .began, .changed: onMove(context.converter.localLocation)
      default: onMove(nil)
      }
    }
  }

  private struct Stage: UIViewRepresentable {
    let plan: HeapPlan
    let real: Double
    let shown: Double
    let isLit: Bool
    let finger: CGPoint?
    let onGrains: (Int) -> Void
    @Environment(\.colorScheme) private var scheme

    func makeCoordinator() -> HeapPicture { HeapPicture(hasDepth: true) }
    func makeUIView(context: Context) -> MTKView { context.coordinator.view }
    func updateUIView(_ view: MTKView, context: Context) {
      _ = scheme
      let picture = context.coordinator
      picture.onGrains = onGrains
      picture.layout(plan)
      picture.set(real: real, shown: shown, isLit: isLit)
      picture.part(at: finger)
    }
  }
#endif
