#if os(iOS)
  import CoreMotion
  import SwiftUI
  import TupaAccount
  import TupaTokens
  import TupaWorld

  /// How an emoji moves. It says what the thing does: a hand waves, rain falls, a plane takes off.
  public enum Move: Sendable {
    case wave, spin, drift, rain, snow, glint, hop, shake

    /// Seconds, with the wait before it starts.
    var length: Double {
      switch self {
      case .wave: 1.8
      case .spin: 2.8
      case .drift, .rain: 2.9
      case .snow: 3.3
      case .glint: 2.6
      case .hop: 2
      case .shake: 1.5
      }
    }
    var wait: Double {
      switch self {
      case .wave, .hop: 0.5
      case .spin, .glint: 0.4
      case .drift, .rain, .snow: 0.3
      case .shake: 0.6
      }
    }
    var anchor: UnitPoint {
      switch self {
      case .wave: .init(x: 0.7, y: 0.82)
      case .shake: .init(x: 0.5, y: 0.9)
      default: .center
      }
    }
    /// Where it is on its way, as part of the whole, angle, and shift in parts of the font size.
    /// The same steps as `packages/app-web/src/moment/moment.css`.
    private var steps: [(at: Double, pose: Pose)] {
      switch self {
      case .wave: [(0.15, .init(17)), (0.35, .init(-11)), (0.55, .init(17)), (0.75, .init(-11)), (1, .init())]
      case .spin: [(1, .init(180))]
      case .drift, .rain: [(0.3, .init(x: 0.18)), (0.7, .init(x: -0.12)), (1, .init())]
      case .snow: [(0.5, .init(90, y: 0.1)), (1, .init(180))]
      case .glint: [(0.25, .init(-9, light: 0.3)), (0.5, .init()), (0.75, .init(-9, light: 0.3)), (1, .init())]
      case .hop: [(0.3, .init(4, x: -0.12, y: 0.05)), (0.65, .init(-9, x: 0.34, y: -0.3)), (1, .init())]
      case .shake: [(0.2, .init(-7)), (0.4, .init(7)), (0.6, .init(-7)), (0.8, .init(7)), (1, .init())]
      }
    }
    func pose(at seconds: Double) -> Pose {
      let along = (seconds - wait) / (length - wait)
      if along <= 0 || along >= 1 { return Pose() }
      var (from, start) = (Pose(), 0.0)
      for step in steps {
        if along <= step.at {
          let part = (along - start) / (step.at - start)
          return from.toward(step.pose, part * part * (3 - 2 * part))
        }
        (from, start) = (step.pose, step.at)
      }
      return Pose()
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
    func toward(_ other: Pose, _ part: Double) -> Pose {
      func mix(_ a: Double, _ b: Double) -> Double { a + (b - a) * part }
      return Pose(
        mix(angle, other.angle), x: mix(x, other.x), y: mix(y, other.y),
        light: mix(light, other.light))
    }
  }

  /// Plays once when it appears and again whenever it is touched. It draws nothing in between.
  private struct Once<Content: View>: View {
    let length: Double
    /// Changes when something else, such as turning the phone, plays it again.
    var again = 0
    @ViewBuilder let content: (_ seconds: Double) -> Content
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var start: Date?

    var body: some View {
      TimelineView(.animation(paused: start == nil)) { clock in
        content(start.map { max(0, clock.date.timeIntervalSince($0)) } ?? 0)
      }
      .onAppear(perform: play)
      .onChange(of: again, play)
      .onTapGesture(perform: play)
      .task(id: start) {
        if start == nil { return }
        try? await Task.sleep(for: .seconds(length))
        if !Task.isCancelled { start = nil }
      }
    }
    private func play() {
      if !reduceMotion, start == nil { start = .now }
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
    private var sway: Sway? { move == .wave && !reduceMotion ? .shared : nil }

    public var body: some View {
      Once(length: move.length, again: sway?.turns ?? 0) { seconds in
        let pose = move.pose(at: seconds)
        Text(emoji)
          .brightness(pose.light)
          .rotationEffect(.degrees(pose.angle), anchor: move.anchor)
          .offset(x: pose.x * size, y: pose.y * size)
          .overlay {
            if move == .rain || move == .snow {
              Specks(count: 3, seconds: seconds, size: size, color: .cool, tall: move == .rain)
                .offset(y: size * 0.55)
            }
          }
      }
      .rotationEffect(.degrees(sway?.angle ?? 0), anchor: move.anchor)
      .animation(.spring(duration: 0.38, bounce: 0.4), value: sway?.angle)
      .onAppear { sway?.follow(true) }
      .onDisappear { sway?.follow(false) }
      .accessibilityHidden(true)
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
    public init(_ celsius: Double, size: CGFloat = 17) { (self.celsius, self.size) = (celsius, size) }
    public var body: some View {
      let feel = warmth(celsius)
      let color: Color = feel < 0 ? .cool : .warm
      let extreme = celsius <= 4 || celsius >= 30
      Once(length: 4) { seconds in
        Text(degreesText(celsius, fahrenheit: preferences.usesFahrenheit)).fontWeight(.bold).monospacedDigit()
          .foregroundStyle(Color.ink.mix(with: color, by: abs(feel), in: .perceptual))
          .overlay {
            if extreme {
              Specks(
                count: 4, seconds: seconds, size: size, color: color, tall: feel > 0,
                rises: feel > 0
              )
              .offset(y: size * (feel > 0 ? -0.4 : 0.4))
            }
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
    case .fog: ("🌫️", .drift)
    case .drizzle: ("🌦️", .rain)
    case .rain: ("🌧️", .rain)
    case .snow: ("❄️", .snow)
    case .thunder: ("⛈️", .rain)
    }
  }

  /// The hand follows the page as it scrolls and the phone as it turns. A quick turn makes it wave.
  @MainActor @Observable public final class Sway {
    public static let shared = Sway()
    fileprivate private(set) var angle = 0.0
    fileprivate private(set) var turns = 0
    @ObservationIgnored private let motion = CMMotionManager()
    @ObservationIgnored private var followers = 0
    @ObservationIgnored private var rest: Task<Void, Never>?
    @ObservationIgnored private var turned = Date.distantPast

    fileprivate func follow(_ on: Bool) {
      followers += on ? 1 : -1
      if followers == 0 { return motion.stopDeviceMotionUpdates() }
      guard on, followers == 1, motion.isDeviceMotionAvailable else { return }
      motion.deviceMotionUpdateInterval = 1.0 / 20
      motion.startDeviceMotionUpdates(to: .main) { data, _ in
        guard let rate = data?.rotationRate.y else { return }
        MainActor.assumeIsolated { Sway.shared.turn(rate) }
      }
    }
    /// Radians in a second.
    private func turn(_ rate: Double) {
      if abs(rate) > 0.15 { lean(rate * 14) }
      if abs(rate) > 2, turned.timeIntervalSinceNow < -1.5 {
        turned = .now
        turns += 1
      }
    }
    /// Points since the last call.
    public func scroll(_ points: CGFloat) {
      if followers > 0, abs(points) > 0.5 { lean(points * 0.9) }
    }
    private func lean(_ degrees: Double) {
      let next = min(24, max(-24, degrees)).rounded()
      if next != angle { angle = next }
      rest?.cancel()
      rest = Task {
        try? await Task.sleep(for: .milliseconds(160))
        if !Task.isCancelled { angle = 0 }
      }
    }
  }
#endif
