import SwiftUI
import TripCore
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI

struct MoneyView: View {
  let plan: TripPlan
  @Environment(RecordStore.self) private var store
  @Environment(Router.self) private var router
  @Environment(Toasts.self) private var toasts
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.colorScheme) private var scheme
  /// The bar fills when the page opens.
  @State private var filled = false

  var body: some View {
    let spent = plan.spent
    if let main = spent.first {
      VStack(alignment: .leading, spacing: 16) {
        total(main, others: Array(spent.dropFirst())).padding(20).pageCard()
        if plan.people.count > 1 { owed.padding(20).pageCard() }
        ForEach(days, id: \.day) { day, expenses in
          VStack(alignment: .leading, spacing: 4) {
            HStack {
              Text(formats.relativeDay(day, in: plan.timeZone) ?? formats.longDay(day))
                .accessibilityAddTraits(.isHeader)
              Spacer()
              if let sum = sum(expenses) { Text(sum).monospacedDigit() }
            }
            .font(tupaFont(15, .semibold, relativeTo: .subheadline)).foregroundStyle(.muted)
            ForEach(expenses) { row($0) }
          }
          .padding(.horizontal, 20).padding(.vertical, 16).pageCard()
          .transition(.opacity)
        }
      }
      .animation(reduceMotion ? nil : .smooth(duration: 0.38), value: plan.expenses)
      .animation(reduceMotion ? nil : .smooth(duration: 0.38), value: plan.owed)
    } else {
      EmptyNote(
        t(plan.readOnly ? "trip.nothingYet" : "money.empty"),
        detail: plan.readOnly ? nil : t("money.emptyBody"),
        action: plan.readOnly ? nil : t("money.add")
      ) {
        router.form = .expense(plan)
      }
      .padding(.horizontal, 20).pageCard()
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
        BudgetBar(part: filled || reduceMotion ? Double(main.minor) / Double(budget) : 0)
          .padding(.top, 8)
          .animation(.smooth(duration: 0.7), value: main.minor)
          .onAppear { withAnimation(.smooth(duration: 0.9).delay(0.35)) { filled = true } }
        HStack {
          Text(t("money.budget", ["amount": formats.money(budget, main.currency)]))
          Spacer()
          Text(
            t(
              left < 0 ? "money.over" : "money.left",
              ["amount": formats.money(abs(left), main.currency)]))
        }
        .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
        if let days = daysLeft, days > 1, left > 0 {
          Text(
            t(
              "money.perDay", ["amount": formats.money(left / days, main.currency), "count": days])
          )
          .font(tupaFont(15, .semibold, relativeTo: .subheadline)).padding(.top, 4)
        }
      }
      if !others.isEmpty {
        let amounts = others.map { formats.money($0.minor, $0.currency) }.joined(separator: "   ")
        Text(t("money.otherCurrency", ["amounts": amounts]))
          .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
      }
    }
  }

  /// Today and the days after it, until the trip is over.
  private var daysLeft: Int? {
    if case .past = plan.phase { return nil }
    let today = Date.now.day(in: plan.timeZone)
    return plan.days.count { $0.day >= today }
  }
  /// What a day cost, when all of it was paid in one currency.
  private func sum(_ expenses: [Expense]) -> String? {
    guard expenses.count > 1, let currency = expenses.first?.purchase.currency,
      expenses.allSatisfy({ $0.purchase.currency == currency })
    else { return nil }
    return formats.money(expenses.reduce(0) { $0 + $1.purchase.totalMinor }, currency)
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
        HStack(spacing: 14) {
          HStack(spacing: -10) {
            face(transfer.from)
            face(transfer.to)
          }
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
          if !plan.readOnly {
            Button(t("money.settle")) { settle(transfer) }
              .font(tupaFont(15, .semibold, relativeTo: .subheadline))
              .buttonStyle(.glass).buttonBorderShape(.capsule)
          }
        }
        .transition(.opacity)
      }
    }
  }

  private func face(_ person: String) -> some View {
    let index = plan.people.firstIndex { $0.id == person }
    return Face(
      index.map { plan.trip.look(plan.people[$0]) }
        ?? PersonLook(name: "?", emoji: nil, assetId: nil, zone: ""),
      index: index ?? 0, side: 38)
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
    ].compactMap(\.self)
    return Button {
      router.form = .expense(plan, expense)
    } label: {
      HStack(spacing: 14) {
        if plan.people.count > 1, let payer = purchase.payer { face(payer) }
        VStack(alignment: .leading, spacing: 1) {
          Text(purchase.title ?? "").font(tupaFont(17, .semibold))
          // What does not fit beside the first goes below it.
          ViewThatFits(in: .horizontal) {
            HStack(spacing: 12) { ForEach(detail, id: \.self) { Text($0) } }
            VStack(alignment: .leading, spacing: 1) { ForEach(detail, id: \.self) { Text($0) } }
          }
          .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
        }
        .multilineTextAlignment(.leading)
        Spacer()
        Text(formats.money(purchase.totalMinor, purchase.currency))
          .fontWeight(.semibold).monospacedDigit()
      }
      .padding(.vertical, 7).frame(minHeight: 58)
    }
    .buttonStyle(RowButton()).allowsHitTesting(!plan.readOnly)
    .contextMenu {
      if !plan.readOnly {
        Button {
          router.form = .expense(plan, expense)
        } label: {
          MenuLabel(t("common.edit"), .edit, scheme)
        }
      }
      if !expense.locked, !plan.readOnly {
        Button(role: .destructive) {
          remove(expense)
        } label: {
          MenuLabel(t("common.delete"), .trash, scheme)
        }
      }
    }
  }
  private func remove(_ expense: Expense) {
    do {
      let undo = try store.remove(expense.id, from: plan.trip)
      toasts.show(t("common.deleted"), undoLabel: t("common.undo")) { try? undo() }
    } catch {
      toasts.show(t("common.saveFailed"))
    }
  }
}
