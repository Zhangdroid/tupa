#if os(iOS)
  import MetalKit
  import SwiftUI

  /// The program of `packages/shared/scenes/src/wall/renderer.ts` in Metal. Keep the two alike. All numbers
  /// come in one row of `u`, see `Row`.
  private let wallShader = """
    #include <metal_stdlib>
    using namespace metal;
    #define dpr u[0].x
    #define night u[0].y
    #define rim u[0].z
    #define ajar u[0].w
    #define hangs u[1].x
    #define count int(u[1].y)
    #define courses int(u[1].z)
    #define time u[1].w
    #define wall u[2]
    #define page u[3].xy
    #define seen u[3].z
    #define ledge u[3].w
    #define deep u[4].rgb
    #define mid u[5].rgb
    #define pale u[6].rgb
    #define ember u[7].rgb
    #define glow u[8].rgb
    #define box(i) u[\(Row.boxes)+i]
    #define state(i) u[\(Row.states)+i]
    #define band(i) u[\(Row.bands)+i]
    /// What is in an opening: its place on the sheet, or that plus 100 for someone. How close it is, and how bright without a lamp.
    #define view(i) u[\(Row.views)+i]

    struct Stone { float4 position [[position]]; };
    vertex Stone stone_vertex(uint index [[vertex_id]]) {
      return { float4(index == 1 ? 3. : -1., index == 2 ? 3. : -1., 0., 1.) };
    }
    static float3 rand3(float2 p) {
      float3 q = fract(p.xyx * float3(.1031, .1030, .0973)); q += dot(q, q.yxz + 33.33);
      return fract((q.xxy + q.yzz) * q.zyx);
    }
    static float3 shade(float tone, float warm, constant float4 *u) {
      float3 cool = tone < .5 ? mix(deep, mid, smoothstep(0., .5, tone)) : mix(mid, pale, (tone - .5) * 2.);
      return mix(mix(cool, ember, smoothstep(.04, .42, warm)), glow, smoothstep(.45, .92, warm));
    }
    static float stones(float2 p, float2 size) {
      float row = floor(p.y / size.y), shift = fmod(row, 2.) * .5, col = floor(p.x / size.x + shift);
      float2 f = float2((p.x / size.x + shift - col) * size.x, p.y - row * size.y);
      float seam = min(min(f.x, size.x - f.x), min(f.y, size.y - f.y));
      return (rand3(float2(row, col) + 5.).x - .5) * .07 + (seam < .8 ? -.1 : seam < 1.8 && f.y > size.y * .5 ? .045 : 0.);
    }
    /// Below zero inside.
    static float arch(float4 b, float2 p) {
      float r = b.z * .5, spring = b.y - b.w + r, dx = abs(p.x - b.x);
      return p.y < spring ? length(float2(dx, p.y - spring)) - r : max(dx - r, p.y - b.y);
    }
    /// A place on the sheet. It stays clear of the pictures beside it.
    static float4 sheet(texture2d<float> views, float slot, float2 at) {
      constexpr sampler smooth(filter::linear);
      float2 size = float2(\(WallSheet.columns), \(WallSheet.rows));
      return views.sample(smooth, (float2(fmod(slot, size.x), floor(slot / size.x)) + clamp(at, .004, .996)) / size);
    }
    // Each pixel takes the color of the nearest of the grains around it, so edges crumble and nothing is flat.
    fragment float4 stone_fragment(Stone in [[stage_in]], constant float4 *u [[buffer(0)]],
        texture2d<float> views [[texture(0)]]) {
      float2 here = in.position.xy / dpr, cell = floor(here / 1.15);
      float2 p = here; float3 r = float3(.5); float best = 9.;
      for (int j = -1; j < 2; j++) for (int i = -1; i < 2; i++) {
        float2 c = cell + float2(i, j); float3 q = rand3(c); float2 g = (c + q.xy) * 1.15;
        float d = distance(g, here); if (d < best) { best = d; p = g; r = rand3(c + 71.7); }
      }
      float2 off = float2(max(wall.x - p.x, p.x - wall.y), wall.z - p.y);
      float out = max(off.x, off.y) > 0. ? length(max(off, 0.)) : 0.;
      float keep = pow(1. - clamp(out / rim, 0., 1.), 2.1);
      if (r.z > keep || here.y > wall.w || (keep < 1. && best > .62 + keep * .5)) discard_fragment();
      float near = 1e4; int who = 0;
      for (int i = 0; i < count; i++) { float d = arch(box(i), p); if (d < near) { near = d; who = i; } }
      float4 b = box(who); float lamp = state(who).x, heap = state(who).y;
      float3 sight = 0.; float open = 0., slot = view(who).x;
      float tone, warm = 0., up = (b.y - p.y) / b.w, side = (p.x - b.x) / (b.z * .5);
      float ring = clamp(b.z * .055, 3.5, 9.), deepness = clamp(b.z * .11, 6., 24.);
      if (near > 0.) {
        tone = .31 + .09 * smoothstep(wall.w, wall.z, p.y);
        bool quiet = false; float line = 0., ends = smoothstep(0., 36., min(p.x - wall.x, wall.y - p.x));
        for (int i = 0; i < courses; i++) if (p.y > band(i).x && p.y < band(i).y) {
          quiet = true; line = min(p.y - band(i).x, band(i).y - p.y);
        }
        if (near < ring) tone += .15 + (near < 1.3 && p.y < b.y - 1. ? .16 : 0.) - (near > ring - 1.2 ? .16 : 0.);
        else {
          tone += stones(float2(p.x - wall.x + 400., wall.w - p.y), float2(46., 22.));
          if (quiet) tone = mix(tone, .2, ends * smoothstep(0., 3., line));
        }
        warm = lamp * .3 * exp(-near / 16.) * (hangs > .5 ? 1. : .3 + .7 * exp(-max(up, 0.) * 2.2)) * (quiet && near > ring ? .25 : 1.);
      } else {
        // The thickness of the wall shows on the side that looks at us from the middle of the page.
        float depth = p.y < b.y - b.w + b.z * .5 ? -near : b.z * .5 - abs(p.x - b.x);
        if (depth < deepness * (.55 + .45 * abs(side))) {
          float k = depth / deepness; tone = .34 - .16 * k + (depth < 1.2 ? .24 : 0.);
          warm = lamp * (.3 + .34 * k) * (hangs > .5 ? 1. : .25 + .75 * exp(-up * 2.6)) + heap * .16 * exp(-up * 5.);
        } else {
          // Behind a lit one stands green stone, darker to the upper right, with the light on its ground.
          float pool = pow(max(0., 1. - length(float2(side * .6, up * 1.25))), 1.35);
          float light = hangs > .5 ? .95 - .4 * up - .12 * side * side : .5 * pool;
          tone = .07 + .05 * (1. - up) + (hangs > .5 ? 0. : lamp * (.3 - .13 * up - .06 * side));
          warm = lamp * light + (1. - lamp) * heap * (.15 * exp(-up * 8. - side * side * 1.6) + .09 * exp(-up * 3.));
          if (slot >= 100.) {
            float size = min(b.z - deepness * 2.4, b.w * .62); float2 at = float2(p.x - b.x, p.y - b.y) / size + float2(.5, .99);
            float4 it = at.x < 0. || at.x > 1. || at.y < 0. || at.y > 1. ? float4(0.) : sheet(views, slot - 100., float2(at.x, at.y / 1.5));
            sight = it.rgb / max(it.a, .01) * mix(float3(.5), mix(float3(.94, .97, 1.), float3(1.1, .94, .76), smoothstep(.3, 1., at.y)), lamp);
            open = it.a * seen;
          } else if (slot >= 0.) {
            // A step of stone holds the lights, so that they never cover what is behind them.
            float foot = b.y - ledge * b.w;
            if (up < ledge) { tone = .2 + .06 * (1. - side * side) + (up > ledge - 2.4 / b.w ? .2 : 0.); warm *= .8; }
            // It fits between the two sides and under the arch, so that nothing is lost. What is beside it goes on.
            float wide = min(b.z - deepness * 1.6, (b.w * (1. - ledge) - deepness) / 1.41) * (1. + .07 * max(view(who).y, smoothstep(.8, 1., lamp)));
            float2 from = mix(here, p, .55), at = clamp(float2((from.x - b.x) / wide + .5, 1. - (foot - from.y) / wide / 1.5), .01, .99);
            // Where nothing in it shines, a window looks closed until its lamp is on.
            sight = sheet(views, slot, at).rgb * mix(mix(.3, .9, view(who).z), 1.04, smoothstep(0., .8, lamp)) * (1. - .1 * night)
              * mix(.7, 1., smoothstep(0., 7., depth - deepness * (.55 + .45 * abs(side))));
            open = up < ledge ? 0. : seen;
          }
          if (hangs > .5) {
            // The door turns on its left hinge. The wider it stands open, the narrower it looks.
            float inner = b.z * .5 - deepness * .9, x = p.x - b.x + inner, turn = ajar * 1.36;
            float wide = 2. * inner * cos(turn), away = 1. - .1 * sin(turn) * clamp(x / wide, 0., 1.);
            float top = p.y - (b.y - b.w), slope = (1. - away) * b.w;
            if (x < wide && top > slope) {
              float at = x / wide, plank = fract(at * 5.);
              tone = .36 - .16 * sin(turn) + (plank < .035 / max(cos(turn), .2) ? -.2 : 0.) + (rand3(float2(floor(at * 5.), 3.)).x - .5) * .08;
              float iron = min(abs(up - .22), abs(up - .66)); if (iron < .016) tone = .1;
              if (length(float2((at - .86) * wide, p.y - b.y + b.w * .44)) < 5.) { tone = .75; warm = .5; }
              else warm = lamp * (.08 + .5 * smoothstep(.93, 1., at)) + .05 * lamp;
              if (abs(x - wide) < 2.) { tone = .7; warm = lamp * .6; }
            } else warm *= .35 + .65 * smoothstep(0., .25, ajar);
          }
        }
      }
      tone -= night * .05;
      float grain = (r.y - .5) * mix(.12, .07, smoothstep(.1, .6, warm));
      float glint = step(.988, r.x) * (1. - warm) * .13 * smoothstep(.12, .5, tone);
      float3 color = mix(shade(clamp(tone + glint, 0., 1.), clamp(warm, 0., 1.), u), sight, open);
      return float4(color * (1. + grain), 1.);
    }

    /// A slip of light: its place, size and share of its opening, the opening, and when it comes.
    struct Slip { float2 at; float2 size; float share, opening, start, unused; };
    struct Light { float4 position [[position]]; float size [[point_size]]; float glows, side; float2 half_; };
    vertex Light light_vertex(uint index [[vertex_id]], constant float4 *u [[buffer(0)]],
        const device Slip *slips [[buffer(1)]]) {
      Slip slip = slips[index];
      float t = clamp((time - slip.start) / .7, 0., 1.), rise = 1. - pow(1. - t, 3.);
      // It grows out of the sill.
      float high = max(.001, slip.size.y * rise);
      Light out;
      out.half_ = float2(slip.size.x, high) * .5 * dpr;
      out.size = out.side = high * dpr + 14. * dpr;
      float2 middle = float2(slip.at.x, slip.at.y - high * .5);
      out.position = float4(middle / page * float2(2., -2.) + float2(-1., 1.), 0., 1.);
      out.glows = step(.0001, t) * mix(.22, 1., smoothstep(0., .08, state(int(slip.opening)).z * 1.08 - slip.share));
      return out;
    }
    // It has a round top, like the door of the house, and a soft halo around it.
    fragment float4 light_fragment(Light in [[stage_in]], float2 at [[point_coord]],
        constant float4 *u [[buffer(0)]]) {
      float2 p = (at - .5) * in.side; float r = in.half_.x;
      float top = p.y + in.half_.y - r;
      float d = top < 0. ? length(float2(p.x, top)) - r : max(abs(p.x) - r, p.y - in.half_.y);
      float core = clamp(.5 - d, 0., 1.), up = clamp(.5 - p.y / (2. * in.half_.y), 0., 1.);
      float halo = .2 * pow(max(0., 1. - max(d, 0.) / (7. * dpr)), 3.);
      float3 tint = mix(mix(ember, glow, .78), glow, smoothstep(0., .8, 1. - up));
      float a = max(core, halo) * in.glows;
      return float4(mix(ember, tint, core) * a, a);
    }
    """

  /// Where the lists begin in the numbers of the shader.
  private enum Row {
    static let boxes = 9
    static let states = boxes + WallPlan.mostOpenings
    static let bands = states + WallPlan.mostOpenings
    static let views = bands + WallPlan.mostBands
    static let count = views + WallPlan.mostOpenings
  }

  private struct Slip {
    var at: SIMD2<Float>
    var size: SIMD2<Float>
    var share: Float
    var opening: Float
    var start: Float
    var unused: Float = 0
  }

  @MainActor final class WallPicture: Painting {
    private var plan: WallPlan?
    private var counts: [Int] = []
    private var slips: (any MTLBuffer)?
    private var lights = 0
    private var lamps = [Glide](repeating: Glide(), count: WallPlan.mostOpenings)
    private var bright = [Glide](repeating: Glide(), count: WallPlan.mostOpenings)
    private var ajar = Glide()
    private var step = 0.0
    private var lifts = [Glide](repeating: Glide(), count: WallPlan.mostOpenings)
    private var views: [WallView?] = []
    private var sheet: (any MTLTexture)?
    private var seen = Glide()
    private var time = 0.0
    private var end = 0.0

    /// Lays out the wall. Lights that were there before stay in place, and new ones grow.
    func build(_ plan: WallPlan, _ counts: [Int]) {
      guard plan != self.plan || counts != self.counts else { return }
      // Words of another size move the openings. That is no reason to let the lights grow again.
      let before = self.counts
      var all: [Slip] = []
      end = 0
      for (index, opening) in plan.openings.enumerated() {
        let shape = WallLights(in: opening, count: index < counts.count ? counts[index] : 0)
        let amount = shape.places.count
        let known = min(index < before.count ? before[index] : 0, amount)
        for (at, place) in shape.places.enumerated() {
          let start =
            at < known
            ? -1
            : 0.12 + Double(index) * 0.05 + Double(at - known) / Double(max(12, amount)) * 0.7
          end = max(end, start + 0.72)
          all.append(
            Slip(
              at: [Float(place.x), Float(place.y)],
              size: [Float(shape.width), Float(shape.height)],
              share: Float(Double(at) / Double(amount)), opening: Float(index),
              start: Float(start)))
        }
      }
      (self.plan, self.counts, lights, time) = (plan, counts, all.count, 0)
      step = WallLights.step(in: plan.openings, counts: counts)
      slips =
        all.isEmpty
        ? nil
        : Easel.shared?.device.makeBuffer(
          bytes: all, length: all.count * MemoryLayout<Slip>.stride, options: .storageModeShared)
      wake()
    }

    func show(lamps: [Double], bright: [Double]?, ajar: Double) {
      for index in 0..<WallPlan.mostOpenings {
        self.lamps[index].to = index < lamps.count ? lamps[index] : 0
        self.bright[index].to = bright.map { index < $0.count ? $0[index] : 0 } ?? 1
      }
      self.ajar.to = ajar
      wake()
    }

    /// What is in the openings, and which of them are pressed.
    func fill(_ views: [WallView?], pressed: [Bool]) {
      for index in 0..<WallPlan.mostOpenings {
        lifts[index].to = index < pressed.count && pressed[index] ? 1 : 0
      }
      if views != self.views, let device = Easel.shared?.device {
        self.views = views
        sheet = WallSheet.texture(of: views, device: device)
        seen = Glide()
      }
      seen.to = 1
      wake()
    }

    override func move(_ seconds: Double, isCalm: Bool) -> Bool {
      let share = isCalm ? 1 : 1 - exp(-seconds * 7)
      var moves = false
      for index in 0..<WallPlan.mostOpenings {
        if lamps[index].move(share, close: 0.002) { moves = true }
        if bright[index].move(share, close: 0.002) { moves = true }
      }
      for index in lifts.indices where lifts[index].move(share, close: 0.002) { moves = true }
      if seen.move(share, close: 0.002) { moves = true }
      if ajar.move(share, close: 0.002) { moves = true }
      if time < end {
        time = isCalm ? end : time + min(0.05, seconds)
        moves = true
      }
      return moves
    }

    override func paint(_ encoder: any MTLRenderCommandEncoder, page: CGSize, scale: CGFloat) {
      guard let plan, let easel = Easel.shared,
        let stone = easel.pipeline("stone", in: wallShader, hasDepth: false),
        let light = easel.pipeline("light", in: wallShader, hasDepth: false)
      else { return }
      var u = [SIMD4<Float>](repeating: .zero, count: Row.count)
      let (openings, bands) = (
        plan.openings.prefix(WallPlan.mostOpenings), plan.bands.prefix(WallPlan.mostBands)
      )
      u[0] = [Float(scale), isDark ? 1 : 0, Float(plan.rim), Float(ajar.now)]
      u[1] = [plan.hasDoor ? 1 : 0, Float(openings.count), Float(bands.count), Float(time)]
      u[2] = [
        Float(plan.wall.minX), Float(plan.wall.maxX), Float(plan.wall.minY), Float(plan.wall.maxY),
      ]
      u[3] = [Float(page.width), Float(page.height), Float(seen.now), Float(step)]
      u.replaceSubrange(4..<9, with: ScenePalette.of(dark: isDark).vectors)
      for (index, one) in openings.enumerated() {
        u[Row.boxes + index] = [
          Float(one.x), Float(one.bottom), Float(one.width), Float(one.height),
        ]
        let (shines, isFull) = (bright[index].now, index < counts.count && counts[index] > 0)
        u[Row.states + index] = [
          Float(lamps[index].now), Float(isFull ? min(1, time / 1.1) * (0.3 + 0.7 * shines) : 0),
          Float(shines), 0,
        ]
      }
      for (index, band) in bands.enumerated() {
        u[Row.bands + index] = [Float(band.lowerBound), Float(band.upperBound), 0, 0]
      }
      for index in 0..<WallPlan.mostOpenings {
        let view = index < views.count ? views[index] : nil
        let slot = view.map { $0.isPerson ? index + 100 : index } ?? -1
        u[Row.views + index] = [
          Float(slot), Float(lifts[index].now), Float(bright[index].now), 0,
        ]
      }
      let length = u.count * MemoryLayout<SIMD4<Float>>.stride
      encoder.setVertexBytes(u, length: length, index: 0)
      encoder.setFragmentBytes(u, length: length, index: 0)
      encoder.setFragmentTexture(sheet ?? WallSheet.empty(easel.device), index: 0)
      encoder.setRenderPipelineState(stone)
      encoder.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 3)
      guard let slips else { return }
      encoder.setRenderPipelineState(light)
      encoder.setVertexBuffer(slips, offset: 0, index: 1)
      encoder.drawPrimitives(type: .point, vertexStart: 0, vertexCount: lights)
    }
  }

  /// A stone wall with lit openings behind real words and buttons, for anything that people count or
  /// choose. `wallOpening` and `wallBand` inside it say where the openings and the quiet courses of
  /// stone are. It draws only while something changes.
  public struct Wall<Content: View>: View {
    let lamps: [Double]
    let things: [Int]
    let bright: [Double]?
    let door: Double?
    let rim: CGFloat
    let content: Content

    /// `lamps` says how bright each opening is, from 0 to 1, in the order in which they stand inside.
    /// `things` is how many small lit windows each holds, and `bright` which part of them shines.
    /// A window where nothing shines stays dim.
    /// `door` hangs a door in the first opening, from 0 (shut) to 1 (wide open).
    public init(
      lamps: [Double], things: [Int] = [], bright: [Double]? = nil, door: Double? = nil,
      rim: CGFloat = 12, @ViewBuilder content: () -> Content
    ) {
      (self.lamps, self.things, self.bright, self.door) = (lamps, things, bright, door)
      (self.rim, self.content) = (rim, content())
    }

    public var body: some View {
      content.backgroundPreferenceValue(WallParts.self) { parts in
        GeometryReader { area in
          let size = area.size
          let openings = parts.filter { !$0.isBand }
          Stage(
            plan: plan(parts, area), views: openings.map(\.view),
            pressed: openings.map(\.isPressed),
            wall: self
          )
          // The canvas reaches beyond the wall on three sides, for the stones that crumble.
          .frame(width: size.width + 2 * rim, height: size.height + rim)
          .offset(x: -rim, y: -rim)
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
      }
    }

    private func plan(_ parts: [WallPart], _ area: GeometryProxy) -> WallPlan {
      var plan = WallPlan(
        wall: CGRect(x: rim, y: rim, width: area.size.width, height: area.size.height), rim: rim,
        openings: [], bands: [], hasDoor: door != nil)
      for part in parts {
        let frame = area[part.bounds].offsetBy(dx: rim, dy: rim)
        if part.isBand {
          let band = Double(frame.minY.rounded())...Double(max(frame.minY, frame.maxY).rounded(.up))
          if !plan.bands.contains(band) { plan.bands.append(band) }
        } else {
          plan.openings.append(
            .init(x: frame.midX, bottom: frame.maxY, width: frame.width, height: frame.height))
        }
      }
      return plan
    }

    private struct Stage: UIViewRepresentable {
      let plan: WallPlan
      let views: [WallView?]
      let pressed: [Bool]
      let wall: Wall
      @Environment(\.colorScheme) private var scheme

      func makeCoordinator() -> WallPicture { WallPicture(hasDepth: false) }
      func makeUIView(context: Context) -> MTKView { context.coordinator.view }
      func updateUIView(_ view: MTKView, context: Context) {
        _ = scheme
        context.coordinator.build(plan, wall.things)
        context.coordinator.fill(views, pressed: pressed)
        context.coordinator.show(lamps: wall.lamps, bright: wall.bright, ajar: wall.door ?? 0)
      }
    }
  }

  private struct WallPart {
    let isBand: Bool
    let bounds: Anchor<CGRect>
    var view: WallView?
    var isPressed = false
  }
  private struct WallParts: PreferenceKey {
    static var defaultValue: [WallPart] { [] }
    static func reduce(value: inout [WallPart], nextValue: () -> [WallPart]) {
      value += nextValue()
    }
  }
  extension View {
    /// An arched opening in the `Wall` around it. The wall draws the `view` in it, in its own grain,
    /// and brings it a little closer while it is pressed.
    public func wallOpening(_ view: WallView? = nil, isPressed: Bool = false) -> some View {
      anchorPreference(key: WallParts.self, value: .bounds) {
        [WallPart(isBand: false, bounds: $0, view: view, isPressed: isPressed)]
      }
    }
    /// Words on the `Wall` around them, with quiet stone behind them.
    public func wallBand() -> some View {
      anchorPreference(key: WallParts.self, value: .bounds) { [WallPart(isBand: true, bounds: $0)] }
    }
  }
#endif
