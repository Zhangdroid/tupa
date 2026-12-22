import SwiftUI
import TripCore
import TupaAppUI
import TupaTokens
import TupaUI

/// The one thing that matters now: how long until the trip begins, what comes next while it lasts,
/// and who owes what once it is over.
struct NextCard: View {
  let plan: TripPlan
  @Environment(Router.self) private var router

  var body: some View {
    switch plan.phase {
    case .undated: EmptyView()
    case .upcoming(let days): card { before(days) }
    case .now: card { during }
    case .past: if plan.people.count > 1, !plan.expenses.isEmpty { card { after } }
    }
  }

  private func card(@ViewBuilder _ content: () -> some View) -> some View {
    VStack(alignment: .leading, spacing: 14) { content() }.padding(18).pageCard()
  }

  private func before(_ days: Int) -> some View {
    let last = plan.details.endDay ?? plan.details.startDay ?? ""
    let open = plan.days.filter {
      $0.stops.isEmpty && $0.day >= plan.details.startDay ?? "" && $0.day <= last
    }
    return Group {
      Text(t("trip.countdown", ["days": days]))
        .font(tupaFont(30, .bold, relativeTo: .title)).tracking(-0.5).monospacedDigit()
      if let stop = plan.next { row(stop, label: t("trip.firstPlan")) }
      HStack {
        Text(t("trip.openDays", ["count": open.count]))
          .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
        Spacer()
        if let day = open.first?.day { add(day) }
      }
    }
  }

  @ViewBuilder private var during: some View {
    if let stop = plan.next {
      TimelineView(.everyMinute) { clock in
        row(stop, label: t(stop.start <= clock.date ? "trip.nowOn" : "trip.upNext"))
      }
    } else {
      HStack {
        Text(t("trip.nothingNext")).font(tupaFont(18, .semibold))
        Spacer()
        add(plan.openingDay())
      }
    }
  }

  private func row(_ stop: Stop, label: String) -> some View {
    HStack(spacing: 10) {
      Button { router.form = .view(plan, stop) } label: {
        HStack(spacing: 14) {
          StopMark(stop: stop)
          VStack(alignment: .leading, spacing: 2) {
            Text(label).font(tupaFont(13, .semibold, relativeTo: .caption)).foregroundStyle(.muted)
            Text(stop.title).font(tupaFont(19, .bold, relativeTo: .headline))
            Text(when(stop)).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
          }
          .multilineTextAlignment(.leading)
        }
      }
      .buttonStyle(RowButton())
      if stop.hasPlace { Directions(stop: stop, near: plan.destinations.first?.name) }
    }
  }
  private func when(_ stop: Stop) -> String {
    let today = stop.day == Date.now.day(in: plan.timeZone)
    return [
      today ? nil : formats.relativeDay(stop.day, in: plan.timeZone) ?? formats.day(stop.day),
      stop.anytime ? t("trip.anytime") : formats.clock(stop.start.clock(in: stop.timeZone)),
      stop.place == stop.title ? nil : stop.place,
    ].compactMap(\.self).joined(separator: " · ")
  }
  private func add(_ day: Day?) -> some View {
    Button(t("trip.addPlan")) { router.form = .stop(plan, day: day) }
      .font(tupaFont(15, .semibold, relativeTo: .subheadline))
      .buttonStyle(.glass).buttonBorderShape(.capsule)
  }

  /// The first person is the one who made the trip.
  @ViewBuilder private var after: some View {
    let me = plan.people.first?.id
    let owed = plan.owed
    let mine = owed.filter { $0.from == me || $0.to == me }
    if mine.isEmpty {
      Text(t(owed.isEmpty ? "money.settled" : "money.owing")).font(tupaFont(20, .bold, relativeTo: .title3))
    } else {
      ForEach(mine) { transfer in
        let amount = formats.money(transfer.minor, transfer.currency)
        Text(t(transfer.to == me ? "trip.owedToYou" : "trip.youOwe", ["amount": amount]))
          .font(tupaFont(20, .bold, relativeTo: .title3)).monospacedDigit()
      }
    }
    if !owed.isEmpty {
      Button(t("trip.seeMoney")) { router.tripPage = .money }
        .font(tupaFont(15, .semibold, relativeTo: .subheadline))
        .buttonStyle(.glass).buttonBorderShape(.capsule)
    }
  }
}
