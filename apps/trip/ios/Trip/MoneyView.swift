import SwiftUI
import TripCore
import TupaRecords
import TupaTokens
import TupaUI

struct MoneyView: View {
  let plan: TripPlan
  @Environment(RecordStore.self) private var store
  @Environment(Router.self) private var router
  @Environment(Toasts.self) private var toasts

  var body: some View {
    let spent = plan.spent
    if let main = spent.first {
      VStack(alignment: .leading, spacing: 30) {
        total(main, others: Array(spent.dropFirst()))
        if plan.people.count > 1 { owed }
        ForEach(days, id: \.day) { day, expenses in
          VStack(alignment: .leading, spacing: 4) {
            Text(formats.relativeDay(day, in: plan.timeZone) ?? formats.longDay(day))
              .font(tupaFont(18, .semibold)).accessibilityAddTraits(.isHeader)
            ForEach(expenses) { row($0) }
          }
        }
      }
    } else {
      EmptyNote(t("money.empty"), detail: t("money.emptyBody"), action: t("money.add")) {
        router.form = .expense(plan)
      }
    }
  }

  private var days: [(day: Day, expenses: [Expense])] {
    Dictionary(grouping: plan.expenses, by: \.purchase.day).sorted { $0.key > $1.key }
      .map { ($0.key, $0.value) }
  }

  @ViewBuilder private func total(
    _ main: (currency: String, minor: Int), others: [(currency: String, minor: Int)]
  ) -> some View {
    VStack(alignment: .leading, spacing: 6) {
      Text(t("money.spent")).font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
      Text(formats.money(main.minor, main.currency))
        .font(tupaFont(44, .bold, relativeTo: .largeTitle)).monospacedDigit().tracking(-0.8)
        .contentTransition(.numericText())
        .minimumScaleFactor(0.6).lineLimit(1)
      if let budget = plan.details.budgetMinor, budget > 0, plan.details.currency == main.currency {
        let left = budget - main.minor
        GeometryReader { area in
          Capsule().fill(.ink.opacity(0.1))
          Capsule().fill(left < 0 ? .danger : .ink)
            .frame(width: area.size.width * min(1, Double(main.minor) / Double(budget)))
        }
        .frame(height: 8).padding(.top, 8).accessibilityHidden(true)
        HStack {
          Text(t("money.budget", ["amount": formats.money(budget, main.currency)]))
          Spacer()
          Text(
            t(
              left < 0 ? "money.over" : "money.left",
              ["amount": formats.money(abs(left), main.currency)]))
        }
        .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
      }
      if !others.isEmpty {
        let amounts = others.map { formats.money($0.minor, $0.currency) }.joined(separator: "   ")
        Text(t("money.otherCurrency", ["amounts": amounts]))
          .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
      }
    }
  }

  @ViewBuilder private var owed: some View {
    let transfers = plan.owed
    VStack(alignment: .leading, spacing: 14) {
      if transfers.isEmpty {
        Text(t("money.settled")).foregroundStyle(.muted)
      } else {
        Text(t("money.owing")).font(tupaFont(18, .semibold)).accessibilityAddTraits(.isHeader)
      }
      ForEach(transfers) { transfer in
        HStack {
          VStack(alignment: .leading, spacing: 1) {
            Text(
              t(
                "money.owes",
                ["from": plan.trip.name(of: transfer.from), "to": plan.trip.name(of: transfer.to)])
            )
            .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
            Text(formats.money(transfer.minor, transfer.currency))
              .font(tupaFont(20, .bold, relativeTo: .title3)).monospacedDigit()
          }
          Spacer()
          Button(t("money.settle")) { settle(transfer) }
            .buttonStyle(QuietButton())
        }
      }
    }
    .padding(.vertical, 18)
    .overlay(alignment: .top) { Rectangle().fill(.line).frame(height: 1) }
    .overlay(alignment: .bottom) { Rectangle().fill(.line).frame(height: 1) }
  }

  private func settle(_ transfer: Transfer) {
    do {
      try store.settle(transfer, in: plan.trip, on: Date.now.day(in: plan.timeZone))
      toasts.show(t("money.settledNow"))
    } catch {
      toasts.show(t("common.saveFailed"))
    }
  }

  private func row(_ expense: Expense) -> some View {
    let purchase = expense.purchase
    let detail = [
      purchase.payer.map { t("money.paidBy", ["name": plan.trip.name(of: $0)]) },
      plan.people.count > 1 ? t("money.split", ["count": purchase.shares.count]) : nil,
    ].compactMap(\.self).joined(separator: "   ")
    return Button {
      router.form = .expense(plan, expense)
    } label: {
      HStack {
        VStack(alignment: .leading, spacing: 1) {
          Text(purchase.title ?? "").font(tupaFont(17, .semibold))
          Text(detail).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
        }
        .multilineTextAlignment(.leading)
        Spacer()
        Text(formats.money(purchase.totalMinor, purchase.currency)).monospacedDigit()
      }
      .frame(minHeight: 58)
    }
    .buttonStyle(RowButton())
  }
}
