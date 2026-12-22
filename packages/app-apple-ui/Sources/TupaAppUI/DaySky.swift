#if os(iOS)
  import SwiftUI
  import TupaTokens
  import TupaWorld

  /// The weather of a day, very faint, at the top of its card: sun light with drifting dust, banks
  /// of cloud, rain or snow. Each `seed`, such as the date, gives its own sky. It only moves while
  /// it can be seen, and stands still for people who prefer less motion.
  /// It follows `packages/app-web/src/moment/day-sky.tsx`.
  public struct DaySky: View {
    let condition: WeatherCondition
    let seed: String
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.colorScheme) private var scheme
    @State private var visible = false
    private static let height: CGFloat = 150

    public init(_ condition: WeatherCondition, seed: String) {
      (self.condition, self.seed) = (condition, seed)
    }
    public var body: some View {
      TimelineView(.animation(minimumInterval: 1 / 24, paused: !visible || reduceMotion)) { clock in
        let sky = Sky(condition: condition, seed: seed, dark: scheme == .dark)
        Canvas { context, size in
          let time = clock.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 86400)
          sky.paint(
            context, width: size.width, at: (reduceMotion ? 0 : time) + sky.vary(3) * 40,
            lean: reduceMotion ? .zero : Tilt.shared.now)
        }
      }
      .frame(height: Self.height)
      .visualEffect { [reduceMotion] view, place in
        // It drifts a little against the scroll, further away than the words.
        let page = place.bounds(of: .scrollView)?.height ?? 0
        let middle = place.frame(in: .scrollView).midY
        let part = page > 0 ? max(-1, min(1, (middle - page / 2) / page * 2)) : 0
        return view.offset(y: reduceMotion ? 0 : -part * 9)
      }
      .mask {
        LinearGradient(
          stops: [.init(color: .black, location: 0.55), .init(color: .clear, location: 1)],
          startPoint: .top, endPoint: .bottom)
      }
      .onScrollVisibilityChange(threshold: 0.01) { visible = $0 }
      .listensToTilt(visible)
      .allowsHitTesting(false).accessibilityHidden(true)
    }
  }

  private struct Sky {
    let condition: WeatherCondition
    let number: Double
    let strength: Double
    let warm, mist, cold, drop: Color

    init(condition: WeatherCondition, seed: String, dark: Bool) {
      self.condition = condition
      number = Double(seed.utf16.reduce(7) { ($0 * 31 + Int($1)) % 9973 })
      strength = dark ? 1 : 1.35
      func color(_ red: Double, _ green: Double, _ blue: Double) -> Color {
        Color(.sRGB, red: red / 255, green: green / 255, blue: blue / 255)
      }
      // Light on a dark card, and a tint on a light one. These are colors of the sky, not of the app.
      warm = dark ? color(255, 206, 128) : color(255, 176, 64)
      mist = dark ? color(255, 255, 255) : color(112, 138, 152)
      cold = dark ? color(140, 214, 255) : color(84, 146, 184)
      drop = dark ? color(214, 238, 255) : color(64, 112, 146)
    }

    /// Always the same for one day, and unlike the day next to it.
    func vary(_ n: Int) -> Double {
      let value = sin(number * 12.9898 + Double(n) * 78.233) * 43758.5453
      return value - value.rounded(.down)
    }
    private var phase: Double { vary(2) * 6.28 }
    private var sunny: Bool { condition == .clear || condition == .partlyCloudy }
    private var drops: Int {
      switch condition {
      case .drizzle: 22
      case .rain, .thunder, .snow: 46
      default: 0
      }
    }

    private func glow(
      _ context: GraphicsContext, _ color: Color, _ x: Double, _ y: Double, _ radius: Double,
      _ alpha: Double, flat: Double = 1
    ) {
      let alpha = min(1, max(0, alpha * strength))
      if alpha == 0 { return }
      var context = context
      context.translateBy(x: x, y: y)
      context.scaleBy(x: 1, y: flat)
      context.fill(
        Path(ellipseIn: CGRect(x: -radius, y: -radius, width: radius * 2, height: radius * 2)),
        with: .radialGradient(
          Gradient(stops: [
            .init(color: color.opacity(alpha), location: 0),
            .init(color: color.opacity(alpha * 0.38), location: 0.42),
            .init(color: color.opacity(0), location: 1),
          ]), center: .zero, startRadius: 0, endRadius: radius))
    }

    /// `lean` is how the phone is held. What is near moves further.
    func paint(_ context: GraphicsContext, width: Double, at t: Double, lean: CGPoint) {
      if sunny {
        paintSun(context, width, t, lean)
      } else {
        glow(context, drops > 0 ? cold : mist, width * 0.78, 16, 150, 0.24)
      }
      if condition != .clear { paintClouds(context, width, t, lean) }
      if drops > 0 { paintFall(context, width, t, lean) }
      if condition == .thunder {
        // Far away: two soft flashes, then a long quiet.
        let since = (t + phase).truncatingRemainder(dividingBy: 7)
        let flash = max(0, 1 - abs(since - 0.2) * 7, 0.7 - abs(since - 0.5) * 5)
        glow(context, mist, width * 0.72, 20, 130, flash * 0.4, flat: 0.7)
      }
    }

    private func paintSun(
      _ context: GraphicsContext, _ width: Double, _ t: Double, _ lean: CGPoint
    ) {
      let x = width * (0.42 + 0.48 * vary(0)) + lean.x * 9
      let y = -16 - vary(1) * 18 + 4 * sin(t * 0.35 + phase) + lean.y * 7
      let breath = sin(t * 0.34 + phase)
      glow(context, warm, x, y, 160 + breath * 6, 0.34)
      glow(context, warm, x, y, 76, 0.26)
      // What a lens makes of the sun, in a row across the card.
      let direction = 0.16 + vary(7) * 0.62 + breath * 0.05
      for i in 0..<5 {
        let far = 42 + vary(11 + i) * 76
        let alpha = 0.08 + 0.05 * sin(phase + Double(i) * 1.31 + t * 0.57)
        glow(
          context, warm, x - direction * far + lean.x * Double(i) * 2, y + far, 2 + vary(33 + i) * 9, alpha)
      }
      for i in 0..<12 {
        let (f, n) = (vary(i + 45), Double(i))
        let dustX = x + f * 146 - 73 + 5 * sin(t * 0.51 + n)
        let dustY = 5 + vary(i + 90) * 76 + 4 * cos(t * 0.35 + n)
        glow(context, warm, dustX, dustY, 1.4 + f * 1.6, 0.24 + 0.2 * sin(t * 0.84 + n))
      }
    }

    private func paintClouds(
      _ context: GraphicsContext, _ width: Double, _ t: Double, _ lean: CGPoint
    ) {
      let fog = condition == .fog
      for layer in 0..<3 {
        let depth = Double(layer + 1)
        let x = width * (0.62 + vary(8 + layer) * 0.26) + sin(t * 0.19 * depth + phase) * 14
          + lean.x * depth * 5
        let y = 11 + depth * (fog ? 26 : 12) + (sunny ? 19 : 0) + lean.y * depth * 3
        for i in 0..<6 {
          let radius = 29 + vary(20 + i) * 24 + (fog ? 22 : 0)
          glow(
            context, mist, x + Double(i - 3) * (fog ? 44 : 22), y + vary(i + layer * 10) * 12,
            radius, sunny ? 0.16 : 0.13, flat: 0.44)
        }
      }
    }

    private func paintFall(
      _ context: GraphicsContext, _ width: Double, _ t: Double, _ lean: CGPoint
    ) {
      let snow = condition == .snow
      for i in 0..<drops {
        let near = vary(i + 60)
        let speed = (snow ? 0.16 : 0.78) * (0.7 + near)
        let way = (t * speed + vary(i + 120)).truncatingRemainder(dividingBy: 1)
        let length = snow ? 0.1 : 4 + near * 7
        let slope = 0.34 * lean.x - 0.09
        let drift = snow ? sin(t * 0.9 + Double(i)) * 4 : 0
        let x = width * (0.36 + vary(i + 180) * 0.64) + slope * (way - 0.5) * 99 + drift
        let y = 8 + way * 122 + lean.y * near * 9
        var line = Path()
        line.move(to: CGPoint(x: x, y: y))
        line.addLine(to: CGPoint(x: x + slope * length, y: y + length))
        let alpha = min(1, (0.14 + near * 0.26) * sin(way * .pi) * strength)
        context.stroke(
          line, with: .color(drop.opacity(max(0, alpha))),
          style: StrokeStyle(lineWidth: snow ? 1.6 + near * 2 : 0.7 + near * 0.6, lineCap: .round))
      }
    }
  }
#endif
