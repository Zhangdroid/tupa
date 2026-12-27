#if os(iOS)
  import CoreMotion
  import SwiftUI
  import TupaUI

  /// How far the phone is turned away from where it is usually held. It comes back by itself,
  /// because it only counts what turns now, and never says where the phone points.
  struct Parallax {
    private var last: TimeInterval?
    private var target = CGPoint.zero
    /// From -1 to 1 on each axis.
    private(set) var point = CGPoint.zero
    /// Seconds in which it finds back when the phone stays as it is. Nil if it waits for the phone.
    var settles: Double?

    mutating func update(time: TimeInterval, pitch: Double, yaw: Double, roll: Double) {
      defer { last = time }
      guard let last else { return }
      let passed = time - last
      guard passed > 0, passed < 0.2 else { return }
      func advance(_ value: Double, _ rate: Double) -> Double {
        // The sensor never rests completely.
        min(1, max(-1, value + (abs(rate) < 0.009 ? 0 : rate) * passed / 0.28))
      }
      if let settles {
        let left = exp(-passed / settles)
        target = CGPoint(x: target.x * left, y: target.y * left)
      }
      target.x = advance(target.x, yaw - 0.7 * roll)
      target.y = advance(target.y, pitch)
      let blend = 1 - exp(-passed / 0.065)
      point.x += (target.x - point.x) * blend
      point.y += (target.y - point.y) * blend
    }
  }

  /// What the phone does in the hand. Pictures lean with it and a waving hand follows it. There is
  /// one for the whole app, and the sensor runs only while something on the screen listens.
  @MainActor @Observable public final class Tilt {
    public static let shared = Tilt()
    /// From -1 to 1 on each axis.
    public private(set) var point = CGPoint.zero
    /// Where eyes look that stay with the person in front of the phone. They come back after a while.
    public private(set) var gaze = CGPoint.zero
    /// The same as `point`, for a drawing that has its own clock and should not be drawn once more.
    @ObservationIgnored private(set) var now = CGPoint.zero
    /// Degrees, for something small that swings along.
    private(set) var angle = 0.0
    /// Counts quick turns.
    private(set) var turns = 0
    @ObservationIgnored private let motion = CMMotionManager()
    @ObservationIgnored private var parallax = Parallax()
    @ObservationIgnored private var eyes = Parallax(settles: 1.6)
    @ObservationIgnored private var listeners: Set<UUID> = []
    @ObservationIgnored private var rest: Task<Void, Never>?
    @ObservationIgnored private var turned = Date.distantPast

    func listen(_ id: UUID, _ on: Bool) {
      if on { listeners.insert(id) } else { listeners.remove(id) }
      if listeners.isEmpty {
        motion.stopDeviceMotionUpdates()
        (parallax, eyes) = (Parallax(), Parallax(settles: 1.6))
        (point, now, gaze) = (.zero, .zero, .zero)
        return
      }
      guard motion.isDeviceMotionAvailable, !motion.isDeviceMotionActive else { return }
      motion.deviceMotionUpdateInterval = 1.0 / 60
      motion.startDeviceMotionUpdates(to: .main) { data, _ in
        guard let data else { return }
        let (rate, time) = (data.rotationRate, data.timestamp)
        MainActor.assumeIsolated { Tilt.shared.turn(rate.x, rate.y, rate.z, at: time) }
      }
    }

    /// Radians in a second, around the short side, the long side and the glass.
    private func turn(_ pitch: Double, _ yaw: Double, _ roll: Double, at time: TimeInterval) {
      if listeners.isEmpty { return }
      parallax.update(time: time, pitch: pitch, yaw: yaw, roll: roll)
      now = parallax.point
      // Around the glass nobody in front of it moves. In a phone that leans back, `roll` comes along
      // with every turn to the side and would take the eyes the wrong way.
      eyes.update(time: time, pitch: pitch, yaw: yaw, roll: 0)
      // The phone turns away to one side, and the person is on the other.
      let next = CGPoint(x: -eyes.point.x, y: -eyes.point.y)
      if abs(next.x - gaze.x) + abs(next.y - gaze.y) > 0.004 { gaze = next }
      if abs(now.x - point.x) + abs(now.y - point.y) > 0.002 { point = now }
      if abs(yaw) > 0.15 { lean(yaw * 14) }
      if abs(yaw) + abs(roll) > 2.6, turned.timeIntervalSinceNow < -1.5 {
        turned = .now
        turns += 1
      }
    }
    /// Points since the last call.
    public func scroll(_ points: CGFloat) {
      if !listeners.isEmpty, abs(points) > 0.5 { lean(points * 0.9) }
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

  extension View {
    /// Keeps the sensor awake while this view is on the screen. Not with reduced motion.
    func listensToTilt(_ on: Bool = true) -> some View { modifier(ListensToTilt(on: on)) }
  }
  private struct ListensToTilt: ViewModifier {
    let on: Bool
    @State private var id = UUID()
    @State private var here = false
    @Environment(\.scenePhase) private var phase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    func body(content: Content) -> some View {
      content
        .onAppear { here = true }
        .onChange(of: on && here && phase == .active && !reduceMotion, initial: true) {
          Tilt.shared.listen(id, $1)
        }
        .onDisappear {
          here = false
          Tilt.shared.listen(id, false)
        }
    }
  }

  /// The assistant, whose eyes stay with the person while the phone turns in the hand.
  struct WatchfulFace: View {
    var lit = true
    var size: CGFloat = 44
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var body: some View {
      AssistantFace(lit: lit, size: size, look: reduceMotion || !lit ? .zero : Tilt.shared.gaze)
        .listensToTilt(lit)
    }
  }

  /// A picture with a little to spare on every side. It leans with the phone and lags behind the
  /// scroll, so it seems to lie further back than what stands on it.
  struct LeaningPlane<Picture: View>: View {
    /// The page that scrolls over it. Nil for a card in a list, which follows its own place.
    var under: PagePlace?
    @ViewBuilder let picture: () -> Picture
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
      GeometryReader { area in
        let (width, height) = (max(1, area.size.width), max(1, area.size.height))
        let rests = reduceMotion || width <= 120
        let lean = CGSize(width: min(width * 0.029, 11), height: min(height * 0.014, 8))
        let slack = min(height * 0.021, 14)
        picture().frame(width: width, height: height)
          .scaleEffect(rests ? 1 : 1.078)
          .modifier(Leans(by: rests ? .zero : lean))
          .modifier(Sinks(by: rests ? 0 : slack, under: under))
          .visualEffect { [inList = under == nil && !rests] view, place in
            let page = place.bounds(of: .scrollView)?.height ?? 0
            let middle = place.frame(in: .scrollView).midY
            let part = page > 0 ? max(-1, min(1, (page / 2 - middle) / page * 2)) : 0
            return view.offset(y: inList ? part * slack : 0)
          }
          .listensToTilt(!rests)
      }
      .clipped()
    }
  }
  /// Only this follows the page, so that the picture is not built again with every frame of a scroll.
  private struct Sinks: ViewModifier {
    let by: CGFloat
    let under: PagePlace?
    func body(content: Content) -> some View {
      let top = by == 0 ? 0 : under?.top ?? 0
      content.offset(y: -by * min(1, max(-1, top / 480)))
    }
  }
  /// Only this follows the sensor, sixty times in a second.
  private struct Leans: ViewModifier {
    let by: CGSize
    func body(content: Content) -> some View {
      let point = by == .zero ? .zero : Tilt.shared.point
      content.offset(x: point.x * by.width, y: point.y * by.height)
    }
  }
#endif
