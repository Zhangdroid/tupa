import SwiftUI
import TripCore
import TupaAppUI
import TupaTokens
import TupaUI

/// The one thing that is still open: days without a plan before the trip, nothing ahead while it
/// lasts, and who owes what once it is over. Then the next one can begin with this one.
struct NextCard: View {
  let plan: TripPlan
  @Environment(Router.self) private var router

  var body: some View {
    switch plan.phase {
    case .undated: EmptyView()
    // The greeting counts the days, and the first plan stands right below.
    case .upcoming: if !open.isEmpty || !plan.openNights.isEmpty { card { before } }
    // The greeting names what comes next, and it stands out among the days themselves.
    case .now: if plan.next == nil { card { during } }
    case .past:
      if plan.people.count > 1, !plan.expenses.isEmpty { card { after } }
      Button { router.form = .trip(nil, like: plan) } label: {
        HStack(spacing: 10) {
          TupaIconView(.plus).frame(width: 22, height: 22)
          Text(t("trip.onceMore")).font(tupaFont(16, .semibold, relativeTo: .callout))
        }
        .padding(.horizontal, 20).frame(minHeight: 48).contentShape(.capsule)
      }
      .buttonStyle(.plain).frame(maxWidth: .infinity)
    }
  }

  private func card(@ViewBuilder _ content: () -> some View) -> some View {
    VStack(alignment: .leading, spacing: 14) { content() }.padding(18).pageCard()
  }

  private var open: [TripPlan.Date] {
    let first = plan.details.startDay ?? ""
    let last = plan.details.endDay ?? first
    return plan.days.filter { $0.stops.isEmpty && $0.day >= first && $0.day <= last }
  }
  @ViewBuilder private var before: some View {
    if !open.isEmpty {
      HStack {
        Text(t("trip.openDays", ["count": open.count])).font(tupaFont(18, .semibold))
        Spacer()
        add(open.first?.day)
      }
    }
    if let night = plan.openNights.first {
      HStack {
        Text(t("trip.openNights", ["count": plan.openNights.count])).font(tupaFont(18, .semibold))
        Spacer()
        if !plan.readOnly {
          Button(t("trip.addStay")) { router.form = .add(plan, day: night, as: .stop(.stay)) }
            .font(tupaFont(15, .semibold, relativeTo: .subheadline))
            .buttonStyle(.glass).buttonBorderShape(.capsule).layoutPriority(1)
        }
      }
    }
  }

  private var during: some View {
    HStack {
      Text(t(plan.days.allSatisfy(\.stops.isEmpty) ? "trip.nothingYet" : "trip.nothingNext"))
       .font(tupaFont(18, .semibold))
      Spacer()
      add(plan.openingDay())
    }
  }

  @ViewBuilder private func add(_ day: Day?) -> some View {
    if !plan.readOnly {
      Button(t("trip.addPlan")) { router.form = .stop(plan, day: day) }
        .font(tupaFont(15, .semibold, relativeTo: .subheadline))
        .buttonStyle(.glass).buttonBorderShape(.capsule).layoutPriority(1)
    }
  }

  /// What the reader still owes or gets.
  @ViewBuilder private var after: some View {
    let owed = plan.owed
    let mine = plan.me.map { standing(owed, of: $0.id) } ?? []
    if mine.isEmpty {
      Text(t(owed.isEmpty ? "money.settled" : "money.owing")).font(
        tupaFont(20, .bold, relativeTo: .title3))
    } else {
      ForEach(mine, id: \.currency) { currency, minor in
        let amount = formats.money(abs(minor), currency)
        Text(t(minor > 0 ? "trip.owedToYou" : "trip.youOwe", ["amount": amount]))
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
