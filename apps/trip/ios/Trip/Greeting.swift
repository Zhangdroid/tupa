import SwiftUI
import TripCore
import TupaAppUI
import TupaTokens
import TupaUI
import TupaWorld

/// Reads the weather where the trip is about to be, or where the person is during it, and keeps it
/// fresh while the screen shows.
struct WithWeather<Content: View>: View {
  let trip: Trip
  /// Where the person is, when the plans of the trip say so.
  var here: TripDestination?
  @ViewBuilder let content: (WorldWeather?) -> Content
  @Environment(Session.self) private var session
  @Environment(\.scenePhase) private var phase

  private struct Point: Hashable {
    let latitude, longitude: Double
    let active: Bool
  }
  var body: some View {
    let here = here ?? trip.destinations.first
    let point = here.flatMap { here in
      here.latitude.flatMap { latitude in
        here.longitude.map {
          Point(latitude: latitude, longitude: $0, active: phase == .active)
        }
      }
    }
    // Samples look nothing up. Their weather is made up, like the rest of them.
    let weather =
      session.isDemo
      ? sampleWeather(country: here?.country)
      : point.flatMap { session.world.weather(latitude: $0.latitude, longitude: $0.longitude) }
    content(weather).task(id: point) {
      guard let point, point.active else { return }
      while !Task.isCancelled {
        await session.world.updateWeather(latitude: point.latitude, longitude: point.longitude)
        try? await Task.sleep(for: .seconds(30 * 60 + 5))
      }
    }
  }
}

/// What a friend would say about the trip now. A plan that it names can be opened. The words stay
/// behind while the cards slide over them.
struct Greeting: View {
  let plan: TripPlan
  /// Says when each sentence comes in.
  let entrance: Entrance
  let place: PagePlace
  let open: (Stop) -> Void
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @ScaledMetric(relativeTo: .title3) private var size: CGFloat = 23

  var body: some View {
    let gone = min(1, max(0, place.top) / 220)
    lines
      .font(tupaFont(23, .semibold, relativeTo: .title3)).foregroundStyle(.muted)
      .shadow(color: .shade.opacity(0.3), radius: 4, y: 1)
      .frame(maxWidth: .infinity, alignment: .leading)
      .scaleEffect(reduceMotion ? 1 : 1 - gone * 0.04, anchor: .top)
      .opacity(1 - gone)
      .offset(y: reduceMotion ? 0 : max(0, place.top) * 0.5)
  }

  private var lines: some View {
    WithWeather(trip: plan.trip, here: plan.whereabouts()) { weather in
      TimelineView(.everyMinute) { clock in
        let brief = plan.brief(now: clock.date, weather: weather)
        VStack(alignment: .leading, spacing: 6) {
          ForEach(Array(brief.enumerated()), id: \.offset) { index, line in
            sentence(line, index)
          }
        }
        .animation(reduceMotion ? nil : .smooth(duration: 0.42), value: brief)
      }
    }
  }

  @ViewBuilder private func sentence(_ line: BriefLine, _ index: Int) -> some View {
    let words = Sentence(
      formats.pieces(line),
      arrival: .init(
        shown: entrance.greets, delay: entrance.slow ? Double(index) * Arrival.length : 0),
      spoken: { tag in
        guard tag == "temp", let celsius = line.celsius else { return "" }
        return degreesText(celsius, fahrenheit: preferences.usesFahrenheit)
      }
    ) { tag in
      switch tag {
      case "temp": if let celsius = line.celsius { Degrees(celsius, size: size) }
      case "sky":
        if let sky = line.sky {
          let (emoji, move) = skyOf(sky.condition, daylight: sky.daylight)
          Living(emoji, move, size: size)
        }
      case "wave": Living("👋", .wave, size: size)
      case "plane": Living("✈️", .hop, size: size)
      case "bag": Living("🧳", .shake, size: size)
      case "spark": Living("✨", .glint, size: size)
      default: EmptyView()
      }
    }
    if let stop = line.stop {
      words.contentShape(.rect).onTapGesture { open(stop) }.accessibilityAddTraits(.isButton)
    } else {
      words
    }
  }
}

/// The order in which an opened trip fills: its name, the greeting, then one card after another.
/// The greeting takes its time once a day. After that it is there with the cards.
@MainActor @Observable final class Entrance {
  /// The name rises to its place.
  private(set) var named = false
  private(set) var greets = false
  private(set) var cards = false
  private(set) var slow = false

  func begin(sentences: Int, reduceMotion: Bool) async {
    if named { return }
    let key = "greeted.day"
    let today = Date.now.day(in: .current)
    slow = !reduceMotion && UserDefaults.standard.string(forKey: key) != today
    UserDefaults.standard.set(today, forKey: key)
    named = true
    if slow {
      try? await Task.sleep(for: .milliseconds(440))
      greets = true
      try? await Task.sleep(for: .seconds(Double(sentences) * Arrival.length))
    } else {
      greets = true
      try? await Task.sleep(for: .milliseconds(120))
    }
    cards = true
  }
  /// Someone who scrolls does not want to wait.
  func finish() {
    if !cards { (named, greets, cards) = (true, true, true) }
  }
}

extension View {
  /// Comes in as number `order` of the cards.
  func revealed(_ shown: Bool, _ order: Int) -> some View {
    modifier(Revealed(shown: shown, order: order))
  }
}
private struct Revealed: ViewModifier {
  let shown: Bool
  let order: Int
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  func body(content: Content) -> some View {
    content
      .opacity(shown ? 1 : 0).offset(y: shown || reduceMotion ? 0 : 18)
      .animation(
        reduceMotion ? nil : .smooth(duration: 0.36).delay(Double(order) * 0.055), value: shown
      )
      .allowsHitTesting(shown).accessibilityHidden(!shown)
  }
}
