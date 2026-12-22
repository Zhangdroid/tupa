import SwiftUI
import TripCore
import TupaAppUI
import TupaTokens
import TupaUI
import TupaWorld

/// Reads the weather where the trip is about to be, or where the person is during it, and keeps it
/// fresh while the screen shows.
private struct WithWeather<Content: View>: View {
  let plan: TripPlan
  @ViewBuilder let content: (WorldWeather?) -> Content
  @Environment(Session.self) private var session
  @Environment(\.scenePhase) private var phase

  private struct Point: Hashable {
    let latitude, longitude: Double
    let active: Bool
  }
  var body: some View {
    let here = plan.whereabouts() ?? plan.destinations.first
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

/// What a friend would say about the trip now. A plan that it names can be opened.
struct Greeting: View {
  let plan: TripPlan
  var lines = 3
  var open: ((Stop) -> Void)?
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  /// Sentences come in one after another the first time in a day. After that they are just there.
  @State private var shown = 0
  private static let size: CGFloat = 18

  var body: some View {
    WithWeather(plan: plan) { weather in
      TimelineView(.everyMinute) { clock in
        let brief = plan.brief(now: clock.date, weather: weather).prefix(lines)
        VStack(alignment: .leading, spacing: 5) {
          ForEach(Array(brief.enumerated()), id: \.offset) { index, line in
            sentence(line)
              .opacity(index < shown ? 1 : 0)
              .offset(y: index < shown || reduceMotion ? 0 : 8)
              .animation(.easeOut(duration: 0.4).delay(Double(index) * 0.28), value: shown)
          }
        }
      }
    }
    .font(tupaFont(Self.size, .medium)).foregroundStyle(.muted)
    .onAppear {
      if Self.greeted(plan.id) {
        withTransaction(\.disablesAnimations, true) { shown = lines }
      } else {
        shown = lines
      }
    }
  }

  @ViewBuilder private func sentence(_ line: BriefLine) -> some View {
    let words = Sentence(
      formats.pieces(line),
      spoken: { $0 == "temp" ? line.celsius.map { degreesText($0) } ?? "" : "" }
    ) { tag in
      switch tag {
      case "temp": if let celsius = line.celsius { Degrees(celsius, size: Self.size) }
      case "sky":
        if let sky = line.sky {
          let (emoji, move) = skyOf(sky.condition, daylight: sky.daylight)
          Living(emoji, move, size: Self.size)
        }
      case "wave": Living("👋", .wave, size: Self.size)
      case "plane": Living("✈️", .hop, size: Self.size)
      case "bag": Living("🧳", .shake, size: Self.size)
      case "spark": Living("✨", .glint, size: Self.size)
      default: EmptyView()
      }
    }
    if let stop = line.stop, let open {
      words.contentShape(.rect).onTapGesture { open(stop) }.accessibilityAddTraits(.isButton)
    } else {
      words
    }
  }

  private static func greeted(_ trip: String) -> Bool {
    let key = "greeted"
    let mark = trip + "/" + Day.today
    let seen = UserDefaults.standard.stringArray(forKey: key) ?? []
    if seen.contains(mark) { return true }
    UserDefaults.standard.set(Array(([mark] + seen).prefix(20)), forKey: key)
    return false
  }
}

/// What the day will be like, when it is known.
struct Forecast: View {
  let plan: TripPlan
  let day: Day
  var body: some View {
    WithWeather(plan: plan) { weather in
      if let known = weather?.days.first(where: { $0.day == day }) {
        let (emoji, move) = skyOf(known.condition, daylight: true)
        HStack(spacing: 5) {
          Living(emoji, move, size: 16)
          Degrees(known.high, size: 16)
        }
        .font(tupaFont(16, .semibold, relativeTo: .callout))
        .id(day)
      }
    }
  }
}
