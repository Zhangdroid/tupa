import Foundation
import TupaWorld

/// One sentence. `text` is a message under `brief`, with what fills it.
public struct BriefLine: Hashable, Sendable {
  public enum Value: Hashable, Sendable {
    case text(String)
    case number(Double)
    /// Hours and minutes, such as `09:30`.
    case clock(String)
    case day(Day)
  }
  public struct Sky: Hashable, Sendable {
    /// Nil is an unknown sky. The time of day still shows.
    public let condition: WeatherCondition?
    public let daylight: Bool
  }
  public let text: String
  public var values: [String: Value] = [:]
  public var celsius: Double?
  public var sky: Sky?
  /// What the sentence talks about. It can be opened.
  public var stop: Stop?
}

/// What a trip is called when nobody named it: its first destination and the year, "Kyoto 2027".
public func defaultTitle(
  _ destinations: [TripDestination], startDay: Day?, in zone: TimeZone, now: Date = .now
) -> String {
  let first = (destinations.first?.name ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
  return first.isEmpty ? "" : first + " " + (startDay ?? now.day(in: zone)).prefix(4)
}

extension Trip {
  /// Where the person is: the only destination, or the one closest to the last plan with a place.
  fileprivate func whereabouts(_ stops: [Stop], now: Date) -> TripDestination? {
    guard destinations.count > 1, case .now = phase else { return destinations.first }
    guard
      let last = stops.last(where: {
        $0.start <= now && $0.details.latitude != nil && $0.details.longitude != nil
      })?.details
    else { return nil }
    func away(_ one: TripDestination) -> Double {
      guard let latitude = one.latitude, let longitude = one.longitude else { return .infinity }
      return hypot(latitude - last.latitude!, longitude - last.longitude!)
    }
    return destinations.min { away($0) < away($1) }
  }
}

extension TripPlan {
  private var stops: [Stop] { days.flatMap(\.stops) }

  public func whereabouts(now: Foundation.Date = .now) -> TripDestination? {
    trip.whereabouts(stops, now: now)
  }

  /// The cities of one day of a trip through several, in the order of its plans, so an excursion
  /// shows as well. The last one is where the day ends: at its last plan after a journey, or where
  /// the night is. A day without either stays where the one before it was. Empty when that cannot be
  /// told, because a wrong city is worse than none. It follows `web/core/brief.ts`.
  public func cities(on day: Day) -> [TripDestination] {
    let places = trip.destinations
    guard places.count > 1 else { return [] }
    /// On the way, so its position says where it begins and not where the day goes on.
    func travels(_ stop: Stop) -> Bool { [.flight, .train, .transport].contains(stop.kind) }
    func city(_ stop: Stop) -> TripDestination? {
      guard !travels(stop), let latitude = stop.details.latitude,
        let longitude = stop.details.longitude
      else { return nil }
      func away(_ one: TripDestination) -> Double {
        guard let north = one.latitude, let east = one.longitude else { return .infinity }
        return hypot(north - latitude, east - longitude)
      }
      // About 150 kilometers. Whatever lies further away is no part of any of them.
      return places.min { away($0) < away($1) }.flatMap { away($0) < 1.5 ? $0 : nil }
    }
    var last: TripDestination?
    for date in days where date.day <= day {
      let moved = date.stops.lastIndex(where: travels)
      let beds = stops.filter {
        $0.kind == .stay && $0.day <= date.day && ($0.endDay ?? $0.day) > date.day
      }
      let after = date.stops.dropFirst(moved.map { $0 + 1 } ?? 0)
      let here = after.compactMap(city).last ?? beds.compactMap(city).last
      if date.day == day {
        let seen = date.stops.compactMap(city)
        guard let end = here ?? seen.last ?? last else { return [] }
        return seen.reduce(into: []) { names, one in
          if one != end, !names.contains(one) { names.append(one) }
        } + [end]
      }
      last = here ?? (moved == nil ? last : nil)
    }
    return []
  }

  /// What a friend would say about this trip right now, in at most three sentences. Every one of
  /// them is true at this moment. A fact that is not known, such as the weather, is left out.
  /// It follows `web/core/brief.ts`.
  public func brief(
    now: Foundation.Date = .now, weather: WorldWeather? = nil, zone: TimeZone = .current
  ) -> [BriefLine] {
    let place = trip.destinations.first?.name ?? trip.title
    let time = now.clock(in: trip.timeZone)
    let hour = Int(time.prefix(2)) ?? 12
    /// A choice in a message has no hyphen.
    func word(_ condition: WeatherCondition) -> BriefLine.Value {
      .text(String(condition.rawValue.prefix { $0 != "-" }))
    }
    func clock(_ text: String, _ values: [String: BriefLine.Value] = [:]) -> BriefLine {
      var line = BriefLine(text: text + (weather == nil ? "" : "Weather"), values: values)
      line.values["time"] = .clock(time)
      line.values["condition"] = weather.map { word($0.now.condition) }
      line.celsius = weather?.now.temperature
      line.sky = .init(
        condition: weather?.now.condition,
        daylight: weather?.now.daylight ?? (6..<19).contains(hour))
      return line
    }

    switch trip.phase {
    case .undated:
      return [clock("timeIn", ["place": .text(place)])]

    case .past:
      let first = trip.details.startDay ?? ""
      let last = trip.details.endDay ?? first
      let count = days.count { $0.day >= first && $0.day <= last }
      let after = BriefLine(text: "after", values: ["place": .text(place)])
      if stops.isEmpty { return [after] }
      let counts = BriefLine(
        text: "afterCount",
        values: ["days": .number(Double(count)), "plans": .number(Double(stops.count))])
      // Weeks later nobody is just coming back.
      let isBack = last.days(until: now.day(in: trip.timeZone)) <= 14
      return isBack ? [after, counts] : [counts]

    case .upcoming(let left):
      let first = BriefLine(
        text: left == 1 ? "tomorrow" : "days",
        values: ["place": .text(place), "days": .number(Double(left))])
      let ahead = trip.timeZone.secondsFromGMT(for: now) - zone.secondsFromGMT(for: now)
      let flight = stops.first { $0.kind == .flight && $0.start > now }
      let arrival = weather?.days.first { $0.day == trip.details.startDay }
      let stay = stops.first { $0.kind == .stay }
      let detail = Schedule.detail(
        days: left, timedFlight: flight?.anytime == false, weather: arrival != nil,
        offset: ahead, stay: stay != nil)
      let last: BriefLine?
      if detail == .flight, let flight {
        last = BriefLine(
          text: "flight", values: ["time": .clock(flight.start.clock(in: flight.timeZone))],
          stop: flight)
      } else if detail == .arrival, let arrival {
        last = BriefLine(
          text: "arrival", values: ["condition": word(arrival.condition)], celsius: arrival.high,
          sky: .init(condition: arrival.condition, daylight: true))
      } else if detail == .offset {
        last = BriefLine(
          text: ahead > 0 ? "ahead" : "behind",
          values: ["hours": .number((Double(abs(ahead)) / 360).rounded() / 10)])
      } else if detail == .stay, let stay {
        last = BriefLine(
          text: "stay", values: ["title": .text(stay.title)], stop: stay)
      } else {
        last = nil
      }
      return [first, clock("timeThere")] + (last.map { [$0] } ?? [])

    case .now:
      // With several places and no clue which one, the greeting names none.
      let here = whereabouts(now: now)?.name ?? (trip.destinations.isEmpty ? trip.title : nil)
      let greeting = BriefLine(
        text: "hello." + (here == nil ? "plain" : Schedule.greeting(hour)),
        values: here.map { ["place": .text($0)] } ?? [:])
      guard let next else {
        return [greeting, clock("timeNow")] + (stops.isEmpty ? [] : [BriefLine(text: "free")])
      }
      let today = now.day(in: trip.timeZone)
      // Today stands right below and opens it into a card, so it is not said twice.
      if next.day == today { return [greeting, clock("timeNow")] }
      let text =
        next.start <= now
        ? "nextNow" : next.day == today.adding(1) ? "nextTomorrow" : "nextLater"
      return [
        greeting, clock("timeNow"),
        BriefLine(
          text: text,
          values: [
            "title": .text(next.title), "time": .clock(next.start.clock(in: next.timeZone)),
            "day": .day(next.day),
          ], stop: next),
      ]
    }
  }
}
