import SwiftUI
import TripCore
import TupaAppUI
import TupaTokens
import TupaUI
import TupaWorld

/// Where a trip goes, on the map. A link from an assistant and typed words bring only a name, and
/// the phone looks that up once.
@MainActor @Observable final class Positions {
  static let shared = Positions()
  struct Point: Hashable { let latitude, longitude: Double }
  private var found: [String: Point] = [:]
  @ObservationIgnored private var asked: Set<String> = []

  private func words(_ place: TripDestination) -> String {
    [place.name, place.detail].compactMap(\.self).joined(separator: ", ")
  }
  func point(of place: TripDestination?) -> Point? {
    guard let place else { return nil }
    if let latitude = place.latitude, let longitude = place.longitude {
      return Point(latitude: latitude, longitude: longitude)
    }
    return found[words(place)]
  }
  func find(_ place: TripDestination?, in zone: TimeZone) async {
    guard let place, point(of: place) == nil else { return }
    let words = words(place)
    guard !words.isEmpty, asked.insert(words).inserted else { return }
    if let position = await PlaceSearch.position(
      of: words, country: place.country,
      timeZone: place.timeZone.flatMap(TimeZone.init(identifier:)) ?? zone)
    {
      found[words] = Point(latitude: position.latitude, longitude: position.longitude)
    } else {
      // Perhaps there was no connection.
      asked.remove(words)
    }
  }
}

/// Where the plans and ideas are that have only a name, as far as Apple Maps knows them.
@MainActor @Observable final class Spots {
  static let shared = Spots()
  enum Answer: Equatable {
    case at(Positions.Point)
    case nowhere
  }
  private var known: [String: Answer] = [:]
  /// Those that could not be asked for, such as without a connection.
  private var failed: Set<String> = []
  /// The map and the photos of the sights ask for the same.
  @ObservationIgnored private var asked: [String: Task<Void, Never>] = [:]

  private func key(_ one: Unplaced, _ near: [TripDestination]) -> String {
    ([one.name, one.address ?? ""] + near.flatMap { [$0.name, $0.detail ?? ""] })
      .joined(separator: "\n")
  }
  /// Nothing while it is looked for.
  func answer(_ one: Unplaced, near: [TripDestination]) -> Answer? {
    let key = key(one, near)
    return known[key] ?? (failed.contains(key) ? .nowhere : nil)
  }
  /// Whether there is nothing more to ask.
  func knows(_ one: Unplaced, near: [TripDestination]) -> Bool { known[key(one, near)] != nil }

  @discardableResult
  func find(_ one: Unplaced, near: [TripDestination], in zone: TimeZone) async -> Positions.Point? {
    let key = key(one, near)
    if known[key] == nil {
      let task =
        asked[key]
        ?? Task {
          var centers: [Positions.Point] = []
          for place in near {
            await Positions.shared.find(place, in: zone)
            if let point = Positions.shared.point(of: place) { centers.append(point) }
          }
          // Without a destination, a name alone could be anywhere. Another time perhaps.
          guard !centers.isEmpty else {
            failed.insert(key)
            return
          }
          do {
            for center in centers {
              for (index, words) in [one.name, one.address].enumerated() {
                guard let words, !words.isEmpty else { continue }
                let found = try await PlaceSearch.spot(
                  words, latitude: center.latitude, longitude: center.longitude,
                  fits: { index == 1 || one.fits($0) })
                if let found {
                  known[key] = .at(.init(latitude: found.latitude, longitude: found.longitude))
                  return
                }
              }
            }
            known[key] = .nowhere
          } catch {
            // No connection, or too many questions at once. The next look asks again.
            failed.insert(key)
          }
        }
      asked[key] = task
      await task.value
      asked[key] = nil
    }
    if case .at(let point) = known[key] { return point }
    return nil
  }
}

/// Keeps something about a place fresh while the screen shows. After a failure it asks again soon.
private struct Fresh: ViewModifier {
  let place: TripDestination?
  /// Of the trip. A destination that is only a name lies in it.
  let zone: TimeZone
  let update: (Positions.Point) async -> Bool
  @Environment(Session.self) private var session
  @Environment(\.scenePhase) private var phase

  private struct Question: Hashable {
    let place: TripDestination?
    let active: Bool
  }
  func body(content: Content) -> some View {
    content.task(id: Question(place: place, active: phase == .active)) {
      guard place != nil, phase == .active, !session.isDemo else { return }
      while !Task.isCancelled {
        await Positions.shared.find(place, in: zone)
        let point = Positions.shared.point(of: place)
        let done = if let point { await update(point) } else { false }
        try? await Task.sleep(for: .seconds(done ? 30 * 60 + 5 : 60))
      }
    }
  }
}

/// Reads the weather where the trip is about to be, or where the person is during it.
struct WithWeather<Content: View>: View {
  let trip: Trip
  /// Where the person is, when the plans of the trip say so.
  var here: TripDestination?
  @ViewBuilder let content: (WorldWeather?) -> Content
  @Environment(Session.self) private var session

  var body: some View {
    let here = here ?? trip.destinations.first
    // Samples look nothing up. Their weather is made up, like the rest of them.
    let weather =
      session.isDemo
      ? sampleWeather(country: here?.country)
      : Positions.shared.point(of: here).flatMap {
        session.world.weather(latitude: $0.latitude, longitude: $0.longitude)
      }
    content(weather).modifier(
      Fresh(place: here, zone: trip.timeZone) {
        await session.world.updateWeather(latitude: $0.latitude, longitude: $0.longitude)
      })
  }
}

/// The weather of one day: the forecast, how it was, or what is usual when no forecast reaches it.
struct WithDayWeather<Content: View>: View {
  let plan: TripPlan
  let day: Day
  @ViewBuilder let content: (WorldWeatherDays.Day?) -> Content
  @Environment(Session.self) private var session

  var body: some View {
    // Each day has the sky of its own city.
    let here = plan.cities(on: day).last ?? plan.whereabouts() ?? plan.destinations.first
    let days = plan.days.map(\.day)
    let weather =
      session.isDemo
      ? sampleDay(day, country: here?.country)
      : Positions.shared.point(of: here).flatMap {
        session.world.weather(on: day, of: days, latitude: $0.latitude, longitude: $0.longitude)
      }
    content(weather).modifier(
      Fresh(place: here, zone: plan.timeZone) { point in
        let near = await session.world.updateWeather(
          latitude: point.latitude, longitude: point.longitude)
        let far = await session.world.updateWeather(
          on: day, of: days, latitude: point.latitude, longitude: point.longitude)
        return near && far
      })
  }
}

/// Says that the weather of far days is no forecast. The last day is the one furthest away.
struct UsualNote: View {
  let plan: TripPlan
  var body: some View {
    if let last = plan.days.last?.day {
      WithDayWeather(plan: plan, day: last) { weather in
        // The note is there before the answer, so that the question is asked.
        Text(weather?.kind == .usual ? t("trip.usualNote") : "")
          .font(tupaFont(13, relativeTo: .caption)).foregroundStyle(.muted)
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
    lines
      .font(tupaFont(23, .semibold, relativeTo: .title3)).foregroundStyle(.muted)
      .shadow(color: .shade.opacity(0.3), radius: 4, y: 1)
      .frame(maxWidth: .infinity, alignment: .leading)
      .modifier(StaysBehind(place: place))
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

/// Only this follows the scroll. The sentences themselves are not worked out again with every frame.
private struct StaysBehind: ViewModifier {
  let place: PagePlace
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  func body(content: Content) -> some View {
    let top = max(0, place.top)
    let gone = min(1, top / 220)
    content
      .scaleEffect(reduceMotion ? 1 : 1 - gone * 0.04, anchor: .top)
      .opacity(1 - gone)
      .offset(y: reduceMotion ? 0 : top * 0.5)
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
