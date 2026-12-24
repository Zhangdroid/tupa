import Foundation

/// What lies between a plan and those before it.
public struct Pause: Sendable {
  /// Minutes that someone can use.
  public let free: Int
  /// When the plans before it are over.
  public let from: Date
  /// A plan that is still on.
  public let clash: Stop?
}

/// Whoever flies is at the airport this many minutes before, so that time is not free.
private let airport = 120

extension Stop {
  /// Nobody waits for a hotel to end.
  fileprivate var over: Date { kind == .stay ? start : end ?? start }
}

/// What lies between each plan and all of those before it. A long plan can outlast the next one.
public func pauses(_ timed: [Stop]) -> [Pause?] {
  var last: Stop?
  return timed.map { stop in
    let before = last
    if before.map({ stop.over >= $0.over }) ?? true { last = stop }
    guard let before else { return nil }
    let minutes = Int((stop.start.timeIntervalSince(before.over) / 60).rounded())
    return Pause(
      free: minutes - (stop.kind == .flight ? airport : 0), from: before.over,
      clash: minutes < 0 && stop.kind != .stay ? before : nil)
  }
}

/// When the free evening of a day begins, such as "18:00". Not every day has one.
public func freeEvening(_ timed: [Stop], day: Day, in zone: TimeZone, now: Date) -> String? {
  guard let last = timed.max(by: { $0.over < $1.over }), last.kind != .flight, last.kind != .train
  else { return nil }
  // Without an end, a plan may well take two hours.
  let over = last.over + (last.end == nil && last.kind != .stay ? 120 * 60 : 0)
  guard over.day(in: zone) == day, over.clock(in: zone) <= "18:30" else { return nil }
  let clock = now.clock(in: zone)
  if now.day(in: zone) != day || clock <= "18:00" { return "18:00" }
  if clock >= "20:00" { return nil }
  // The next half hour.
  let half = (now.timeIntervalSince1970 / 1800).rounded(.up) * 1800
  return Date(timeIntervalSince1970: half).clock(in: zone)
}

extension TripPlan {
  /// What could fill this free time: the ideas near the plan before it come first, then the others
  /// in their order. Only for a free stretch or an empty day, because otherwise nobody asked.
  public func ideas(for day: Day?, at time: String?) -> [Idea] {
    let stops = days.first { $0.day == day }?.stops ?? []
    guard day != nil, time != nil || stops.isEmpty else { return [] }
    let here = stops.last {
      $0.details.latitude != nil && !$0.anytime && $0.start.clock(in: $0.timeZone) <= time ?? ""
    }?.details
    func away(_ idea: Idea) -> Double {
      guard let lat = here?.latitude, let lng = here?.longitude,
        let there = idea.latitude, let east = idea.longitude
      else { return .infinity }
      return hypot(lat - there, (lng - east) * cos(lat * .pi / 180))
    }
    let sorted = ideas.enumerated()
      .map { (at: $0.offset, away: away($0.element), idea: $0.element) }
      .sorted { ($0.away, $0.at) < ($1.away, $1.at) }
    return sorted.prefix(4).map(\.idea)
  }
}
