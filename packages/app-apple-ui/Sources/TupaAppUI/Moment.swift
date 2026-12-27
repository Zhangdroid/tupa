#if os(iOS)
  import SwiftUI
  import TupaAccount
  import TupaTokens
  import TupaWorld

  /// How an emoji moves. It says what the thing does: a hand waves, rain falls, a plane is in the air.
  public enum Move: Sendable {
    case wave, spin, drift, rain, snow, glint, hop, shake

    /// Seconds without the wait before it starts.
    private var time: Double {
      switch self {
      case .wave: 1.9
      case .spin: 7
      case .drift, .rain: 5.2
      case .snow: 5.6
      case .glint: 3.6
      case .hop: 4.6
      case .shake: 1.5
      }
    }
    private var wait: Double {
      switch self {
      case .wave, .hop: 0.5
      case .spin, .glint: 0.4
      case .drift, .rain, .snow: 0.3
      case .shake: 0.6
      }
    }
    var length: Double { wait + time }
    var anchor: UnitPoint {
      switch self {
      case .wave: .init(x: 0.7, y: 0.82)
      case .shake: .init(x: 0.5, y: 0.9)
      default: .center
      }
    }
    /// Every way is one smooth curve that starts and ends at rest where it began, so nothing jerks or
    /// jumps back. `packages/app-web/src/moment/moves.ts` has the same, with a test for it.
    func pose(at seconds: Double) -> Pose {
      let part = (seconds - wait) / time
      if part <= 0 || part >= 1 { return Pose() }
      let turn = 2 * Double.pi
      /// Swells and settles, slowest at both ends.
      let swell = pow(sin(.pi * part), 2)
      return switch self {
      case .wave: Pose(18 * swell * sin(turn * 3 * part))
      // One whole turn. After half of one, the light on the sun would jump.
      case .spin: Pose(360 * pow(part, 3) * (part * (6 * part - 15) + 10))
      case .drift: Pose(x: 0.16 * swell * sin(turn * part))
      case .rain: Pose(x: 0.1 * swell * sin(turn * part))
      case .snow: Pose(26 * swell * sin(turn * part), y: 0.1 * swell)
      case .glint: Pose(-8 * swell, light: 0.3 * pow(sin(turn * part), 2))
      // Its nose goes up as it climbs and down as it sinks.
      case .hop: Pose(-7 * swell * sin(turn * part), x: 0.12 * swell, y: -0.2 * swell)
      case .shake: Pose(7 * swell * sin(turn * 4 * part))
      }
    }
  }

  struct Pose {
    var angle: Double
    var x: Double
    var y: Double
    var light: Double
    init(_ angle: Double = 0, x: Double = 0, y: Double = 0, light: Double = 0) {
      (self.angle, self.x, self.y, self.light) = (angle, x, y, light)
    }
  }

  /// Plays when it appears, whenever it is touched, and again after a pause for as long as someone can
  /// see it. It draws nothing in between.
  /// What moves is built once and stays outside the clock. Built with every frame, words would be
  /// measured again, and with them the whole card they stand in.
  private struct Now<Moving: ViewModifier>: ViewModifier {
    let length: Double
    /// Changes when something else, such as turning the phone, plays it again.
    var again = 0
    let moving: (_ seconds: Double) -> Moving
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var phase
    @State private var start: Date?
    @State private var touched = 0
    @State private var seen = true

    private struct Turn: Hashable {
      let again, touched: Int
      let plays: Bool
    }
    func body(content: Content) -> some View {
      TimelineView(.animation(paused: start == nil)) { clock in
        content.modifier(moving(start.map { max(0, clock.date.timeIntervalSince($0)) } ?? 0))
      }
      .onTapGesture { touched += 1 }
      .onScrollVisibilityChange(threshold: 0.4) { seen = $0 }
      .task(
        id: Turn(again: again, touched: touched, plays: seen && phase == .active && !reduceMotion)
      ) {
        guard seen, phase == .active, !reduceMotion else {
          start = nil
          return
        }
        while !Task.isCancelled {
          start = .now
          try? await Task.sleep(for: .seconds(length))
          if Task.isCancelled { return }
          start = nil
          try? await Task.sleep(for: .seconds(5))
        }
      }
    }
  }

  /// An emoji with a small life of its own. It is a detail in a sentence, never a button or an icon.
  public struct Living: View {
    let emoji: String
    let move: Move
    let size: CGFloat
    public init(_ emoji: String, _ move: Move, size: CGFloat = 17) {
      (self.emoji, self.move, self.size) = (emoji, move, size)
    }
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// The hand follows the page as it scrolls and the phone as it turns. A quick turn makes it wave.
    private var tilt: Tilt? { move == .wave && !reduceMotion ? .shared : nil }

    public var body: some View {
      Still(emoji: emoji)
        .modifier(
          Now(length: move.length, again: tilt?.turns ?? 0) {
            Posed(move: move, seconds: $0, size: size)
          }
        )
        .rotationEffect(.degrees(tilt?.angle ?? 0), anchor: move.anchor)
        .animation(.spring(duration: 0.38, bounce: 0.4), value: tilt?.angle)
        .listensToTilt(move == .wave)
        .accessibilityHidden(true)
    }
  }

  /// An emoji as a picture, which can stand between two pixels. Text would step from one to the next.
  /// A `drawingGroup` looks the same, but the screen stood still for a moment when many of them came
  /// back into view.
  private struct Still: View {
    let emoji: String
    @Environment(\.font) private var font
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.displayScale) private var scale
    @State private var drawn: (look: Look, image: UIImage)?
    /// So that no part of it is cut off.
    private static let room: CGFloat = 3
    private static var known: [Look: UIImage] = [:]

    private struct Look: Hashable {
      let emoji: String
      let font: Font?
      let typeSize: DynamicTypeSize
      let scale: CGFloat
    }
    var body: some View {
      let look = Look(emoji: emoji, font: font, typeSize: typeSize, scale: scale)
      let image = Self.known[look] ?? (drawn?.look == look ? drawn?.image : nil)
      // The text keeps the place and the line that the picture stands on.
      Text(emoji).opacity(image == nil ? 1 : 0)
        .overlay {
          if let image { Image(uiImage: image).fixedSize().padding(-Self.room) }
        }
        .task(id: look) {
          guard Self.known[look] == nil else { return }
          let page = ImageRenderer(
            content: Text(emoji).font(font).padding(Self.room).dynamicTypeSize(typeSize))
          page.scale = scale
          guard let image = page.uiImage else { return }
          Self.known[look] = image
          drawn = (look, image)
        }
    }
  }

  private struct Posed: ViewModifier {
    let move: Move
    let seconds: Double
    let size: CGFloat
    func body(content: Content) -> some View {
      let pose = move.pose(at: seconds)
      content
        .brightness(pose.light)
        .rotationEffect(.degrees(pose.angle), anchor: move.anchor)
        // An offset lands on whole pixels, and a slow move would tick along them.
        .transformEffect(.init(translationX: pose.x * size, y: pose.y * size))
        .overlay {
          if move == .rain || move == .snow {
            Specks(count: 3, seconds: seconds, size: size, color: .cool, tall: move == .rain)
              .offset(y: size * 0.55)
          }
        }
    }
  }

  private struct Feels: ViewModifier {
    let seconds: Double
    let size: CGFloat
    let color: Color
    let hot: Bool
    func body(content: Content) -> some View {
      content.overlay {
        Specks(count: 4, seconds: seconds, size: size, color: color, tall: hot, rises: hot)
          .offset(y: size * (hot ? -0.4 : 0.4))
      }
    }
  }

  /// Drops, flakes, frost and heat: a few specks that fall or rise and are gone.
  private struct Specks: View {
    let count: Int
    let seconds: Double
    let size: CGFloat
    let color: Color
    let tall: Bool
    var rises = false
    var body: some View {
      HStack(spacing: size * 0.18) {
        ForEach(0..<count, id: \.self) { index in
          let along = (seconds - 0.5 - Double(index) * 0.17) / 0.9
          let part = along > 0 && along < 3 ? along.truncatingRemainder(dividingBy: 1) : 0
          Capsule().fill(color).frame(width: 2, height: tall ? 4 : 2)
            .opacity(part == 0 ? 0 : sin(part * .pi))
            .offset(y: part * size * (rises ? -0.55 : 0.5))
        }
      }
      .allowsHitTesting(false)
    }
  }

  /// A temperature whose color says how it feels. Frost falls from it, or heat rises.
  public struct Degrees: View {
    let celsius: Double
    let size: CGFloat
    @Environment(Preferences.self) private var preferences
    public init(_ celsius: Double, size: CGFloat = 17) {
      (self.celsius, self.size) = (celsius, size)
    }
    public var body: some View {
      let feel = warmth(celsius)
      let color: Color = feel < 0 ? .cool : .warm
      let extreme = celsius <= 4 || celsius >= 30
      Text(degreesText(celsius, fahrenheit: preferences.usesFahrenheit)).fontWeight(.bold)
        .monospacedDigit()
        .foregroundStyle(Color.ink.mix(with: color, by: abs(feel), in: .perceptual))
        .overlay {
          // In mild weather nothing moves, so nothing needs a clock.
          if extreme {
            Color.clear.modifier(
              Now(length: 4) { Feels(seconds: $0, size: size, color: color, hot: feel > 0) })
          }
        }
    }
  }

  /// The sky as an emoji, and how it moves.
  public func skyOf(_ condition: WeatherCondition?, daylight: Bool) -> (emoji: String, move: Move) {
    switch condition ?? .clear {
    case .clear: daylight ? ("☀️", .spin) : ("🌙", .glint)
    case .partlyCloudy: daylight ? ("🌤️", .drift) : ("☁️", .drift)
    case .cloudy: ("☁️", .drift)
    case .fog: ("☁️", .drift)
    case .drizzle: ("🌦️", .rain)
    case .rain: ("🌧️", .rain)
    case .snow: ("❄️", .snow)
    case .thunder: ("⛈️", .rain)
    }
  }
#endif
