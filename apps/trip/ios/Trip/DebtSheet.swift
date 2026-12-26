import SwiftUI
import TripCore
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI

/// The expenses that one line of who owes whom comes from.
struct DebtSheet: View {
  let plan: TripPlan
  let debt: Transfer
  @Environment(Router.self) private var router
  @Environment(Session.self) private var session

  /// An expense that changes on another device may turn the debt around, or end it.
  private var now: Transfer? {
    let settled = plan.settlement { [target = plan.details.settleCurrency] from, day in
      target.flatMap { session.world.rate(from: from, to: $0, on: day) }
    }
    return settled.owed.first {
      $0.currency == debt.currency && Set([$0.from, $0.to]) == Set([debt.from, debt.to])
    }
  }

  private struct Part: Identifiable {
    let expense: Expense
    let debt: Repayment
    var id: String { expense.id }
  }

  var body: some View {
    let now = now
    let from = now?.from ?? debt.from
    let parts = (now?.repayments ?? []).compactMap { one in
      plan.expenses.first { $0.id == one.purchaseId }.map { Part(expense: $0, debt: one) }
    }
    .sorted { $0.expense.purchase.day > $1.expense.purchase.day }
    let title = plan.between(
      from, now?.to ?? debt.to, ["money.owes", "money.youOwe", "money.owesYou"])
    GlassSheet(title, close: t("common.close")) {
      ScrollView {
        VStack(alignment: .leading, spacing: 4) {
          Text(now.map { formats.money($0.minor, $0.currency) } ?? t("money.settled"))
            .font(tupaFont(32, .bold, relativeTo: .largeTitle)).monospacedDigit()
            .lineLimit(1).minimumScaleFactor(0.6)
          if let now, parts.contains(where: { $0.debt.currency != now.currency }) {
            Text(t("money.converted"))
              .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
          }
          ForEach(parts) { row($0, from) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 24).padding(.top, 4).padding(.bottom, 24)
      }
      .scrollBounceBehavior(.basedOnSize)
    }
    .presentationDetents([.medium, .large])
  }

  private func row(_ part: Part, _ from: String) -> some View {
    let purchase = part.expense.purchase
    let day = formats.relativeDay(purchase.day, in: plan.timeZone) ?? formats.day(purchase.day)
    let whole = t(
      "money.ofTotal", ["amount": formats.money(purchase.totalMinor, purchase.currency)])
    // What goes the other way makes it smaller.
    let sign = part.debt.from == from ? "" : "\u{2212}"
    return Button {
      router.form = .expense(plan, part.expense)
    } label: {
      HStack(spacing: 14) {
        VStack(alignment: .leading, spacing: 4) {
          Text(purchase.title ?? "").font(tupaFont(17, .semibold))
          Text("\(day) · \(whole)")
            .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
        }
        .multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
        Text(sign + formats.money(part.debt.minor, part.debt.currency))
          .fontWeight(.semibold).monospacedDigit()
          .lineLimit(1).minimumScaleFactor(0.6).layoutPriority(1)
      }
      .padding(.vertical, 7).frame(minHeight: 58)
    }
    .buttonStyle(RowButton()).allowsHitTesting(!plan.readOnly)
  }
}

extension TripPlan {
  /// A sentence about two people, which speaks to the person who reads it: about others, about what
  /// they give, and about what they get.
  @MainActor func between(_ from: String, _ to: String, _ texts: [String]) -> String {
    t(
      from == trip.me?.id ? texts[1] : to == trip.me?.id ? texts[2] : texts[0],
      ["from": trip.name(of: from), "to": trip.name(of: to)])
  }
}
