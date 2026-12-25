import SwiftUI
import TripCore
import TupaAppUI
import TupaTokens
import TupaUI

/// When to leave for a plan. Only if both places are known and near enough to walk.
/// It stands above the way there, `content`, and leaves no gap when there is nothing to say.
struct OnFoot<Content: View>: View {
  let plan: TripPlan
  let stop: Stop
  /// Someone who is there needs no way.
  var isThere = false
  @ViewBuilder let content: Content
  @Environment(Session.self) private var session
  @State private var minutes = 0

  var body: some View {
    VStack(alignment: .leading, spacing: 14) {
      if minutes > 0, !isThere, let from = plan.cameFrom(stop) {
        TimelineView(.everyMinute) { clock in
          let leave = stop.start.addingTimeInterval(Double(-60 * minutes))
          // Nobody can leave before the plan before is over.
          let ends = from.day == stop.day && from.kind != .stay ? from.end : nil
          let late = ends.flatMap { $0 > max(leave, clock.date) ? $0 : nil }
          // It begins soon, and the time to leave for it is over.
          let hurries = late == nil && leave <= clock.date && clock.date < stop.start
          let there = hurries ? clock.date.addingTimeInterval(Double(60 * minutes)) : nil
          Text(
            t(
              late != nil
                ? "trip.tightWalk"
                : hurries ? "trip.lateWalk" : leave > clock.date ? "trip.leaveBy" : "trip.onFoot",
              [
                "time": formats.clock((late ?? there ?? leave).clock(in: stop.timeZone)),
                "duration": formats.duration(minutes: minutes), "title": from.title,
              ])
          )
          .font(tupaFont(15, relativeTo: .subheadline)).monospacedDigit()
          .multilineTextAlignment(.leading)
          .fixedSize(horizontal: false, vertical: true)
        }
      }
      content
    }
    .task(id: stop) { minutes = await find() }
  }

  private func find() async -> Int {
    guard let from = plan.cameFrom(stop), let a = await place(of: from),
      let b = await place(of: stop)
    else { return 0 }
    return onFoot(kilometers(a, b)) ?? 0
  }
  private func place(of stop: Stop) async -> (latitude: Double, longitude: Double)? {
    if let latitude = stop.details.latitude, let longitude = stop.details.longitude {
      return (latitude, longitude)
    }
    guard !session.isDemo, let one = Unplaced(stop) else { return nil }
    let found = await Spots.shared.find(one, near: plan.destinations, in: stop.timeZone)
    return found.map { ($0.latitude, $0.longitude) }
  }
}
