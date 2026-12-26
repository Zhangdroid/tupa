import SwiftUI
import TripCore
import TupaAccount
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI
import TupaWorld

struct MoneyView: View {
  let plan: TripPlan
  @Environment(RecordStore.self) private var store
  @Environment(Router.self) private var router
  @Environment(Toasts.self) private var toasts
  @Environment(Session.self) private var session
  @Environment(AccountStore.self) private var account
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.colorScheme) private var scheme
  @Environment(\.dynamicTypeSize) private var typeSize
  /// Words and their amount: beside each other, or below when large words would break.
  private var withAmount: AnyLayout {
    typeSize >= .xxxLarge
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
      : AnyLayout(HStackLayout(spacing: 14))
  }
  /// The face and its words: the largest words need its width too.
  private var withFace: AnyLayout {
    typeSize >= .accessibility4
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
      : AnyLayout(HStackLayout(spacing: 14))
  }
  /// The bar fills when the page opens.
  @State private var filled = false

  var body: some View {
    let settled = settlement
    let spent = settled.spent
    if let main = spent.first {
      VStack(alignment: .leading, spacing: 16) {
        total(main, others: Array(spent.dropFirst()), converted: settled.converted).padding(20)
          .pageCard()
        if plan.people.count > 1 || spent.count > 1 || plan.details.settleCurrency != nil {
          owed(settled).padding(20).pageCard()
        }
        ForEach(days, id: \.day) { day, expenses in
          VStack(alignment: .leading, spacing: 4) {
            withAmount {
              Text(formats.relativeDay(day, in: plan.timeZone) ?? formats.longDay(day))
                .accessibilityAddTraits(.isHeader)
                .frame(maxWidth: .infinity, alignment: .leading)
              if let sum = sum(expenses) { Text(sum).monospacedDigit() }
            }
            .font(tupaFont(15, .semibold, relativeTo: .subheadline)).foregroundStyle(.muted)
            ForEach(expenses) { row($0) }
          }
          .padding(.horizontal, 20).padding(.vertical, 16).pageCard()
          .transition(.opacity)
        }
        let paidBack = repaid(plan.payments)
        if !paidBack.isEmpty {
          VStack(alignment: .leading, spacing: 4) {
            Text(t("money.repaid")).accessibilityAddTraits(.isHeader)
              .font(tupaFont(15, .semibold, relativeTo: .subheadline)).foregroundStyle(.muted)
            ForEach(paidBack) { line($0).transition(.opacity) }
          }
          .frame(maxWidth: .infinity, alignment: .leading)
          .padding(.horizontal, 20).padding(.vertical, 16).pageCard()
          .transition(.opacity)
        }
      }
      .animation(reduceMotion ? nil : .smooth(duration: 0.38), value: plan.expenses)
      .animation(reduceMotion ? nil : .smooth(duration: 0.38), value: settled.owed)
      .animation(reduceMotion ? nil : .smooth(duration: 0.38), value: plan.payments)
      .task(id: needs) { await session.world.updateRates(needs) }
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

  private var needs: [WorldRateNeed] {
    plan.details.settleCurrency.map { plan.rateNeeds(for: $0) } ?? []
  }
  private var settlement: Settlement {
    plan.settlement { [target = plan.details.settleCurrency] from, day in
      target.flatMap { session.world.rate(from: from, to: $0, on: day) }
    }
  }
  /// The budget is in the money of the place, so it follows the total into another one.
  private func budget(in currency: String) -> Int? {
    guard let budget = plan.details.budgetMinor, budget > 0, let own = plan.details.currency else {
      return nil
    }
    if own == currency { return budget }
    let rate =
      plan.details.rates?[own]
      ?? session.world.rate(from: own, to: currency, on: Date.now.day(in: plan.timeZone))
    return rate.map { convert(budget, own, to: currency, rate: $0) }
  }

  private var days: [(day: Day, expenses: [Expense])] {
    Dictionary(grouping: plan.expenses, by: \.purchase.day).sorted { $0.key > $1.key }
      .map { ($0.key, $0.value) }
  }

  @ViewBuilder private func total(
    _ main: (currency: String, minor: Int), others: [(currency: String, minor: Int)],
    converted: Bool
  ) -> some View {
    VStack(alignment: .leading, spacing: 6) {
      Text(t("money.spent")).font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
      Text(formats.money(main.minor, main.currency))
        .font(tupaFont(44, .bold, relativeTo: .largeTitle)).monospacedDigit().tracking(-0.8)
        .contentTransition(.numericText())
        .minimumScaleFactor(0.6).lineLimit(1)
      if !others.isEmpty {
        let amounts = others.map { formats.money($0.minor, $0.currency) }.joined(separator: " + ")
        Text(t("money.otherCurrency", ["amounts": amounts]))
          .font(tupaFont(17, .semibold)).monospacedDigit()
      }
      if let share = share(in: main.currency) {
        Text(t("money.yourShare", ["amount": formats.money(share, main.currency)]))
          .font(tupaFont(17, .semibold)).monospacedDigit().contentTransition(.numericText())
      }
      if let budget = budget(in: main.currency) {
        let left = budget - main.minor
        BudgetBar(part: filled || reduceMotion ? Double(main.minor) / Double(budget) : 0)
          .padding(.top, 8)
          .animation(.smooth(duration: 0.7), value: main.minor)
          .onAppear { withAnimation(.smooth(duration: 0.9).delay(0.35)) { filled = true } }
        withAmount {
          Text(t("money.budget", ["amount": formats.money(budget, main.currency)]))
            .frame(maxWidth: .infinity, alignment: .leading)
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
      if case .past = plan.phase, let start = plan.details.startDay {
        let length = start.days(until: plan.details.endDay ?? start) + 1
        if length > 1 {
          Text(t("money.aDay", ["amount": formats.money(main.minor / length, main.currency)]))
            .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
        }
      }
      if converted {
        Text(t("money.converted")).font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(
          .muted)
      }
    }
  }

  /// What of it is for the person who reads. Alone it is everything, which needs no words.
  private func share(in currency: String) -> Int? {
    guard plan.people.count > 1, let me = plan.me else { return nil }
    return plan.share(of: me.id, in: currency) { from, day in
      session.world.rate(from: from, to: currency, on: day)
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

  private func owed(_ settled: Settlement) -> some View {
    // What the person who reads has to do or to get comes first.
    let me = plan.me?.id
    let isMine = { (one: Transfer) in one.from == me || one.to == me }
    let transfers = settled.owed.filter(isMine) + settled.owed.filter { !isMine($0) }
    let mine = plan.me.map { standing(transfers, of: $0.id) } ?? []
    return VStack(alignment: .leading, spacing: 14) {
      if plan.people.count > 1 {
        VStack(alignment: .leading, spacing: 4) {
          if mine.isEmpty {
            Text(t(transfers.isEmpty ? "money.settled" : "money.owing"))
          } else {
            // One line for what comes in and one for what goes out, in any number of currencies.
            ForEach(["trip.owedToYou", "trip.youOwe"], id: \.self) { way in
              let sums = mine.filter { ($0.minor > 0) == (way == "trip.owedToYou") }
              if !sums.isEmpty {
                let amount = sums.map { formats.money(abs($0.minor), $0.currency) }
                  .joined(separator: " + ")
                Text(t(way, ["amount": amount]))
                  .monospacedDigit().contentTransition(.numericText())
              }
            }
          }
        }
        .font(tupaFont(20, .bold, relativeTo: .title3)).accessibilityAddTraits(.isHeader)
      }
      // One choice for all rows, so their buttons stay in line.
      ViewThatFits(in: .horizontal) {
        ForEach(SettleButton.allCases, id: \.self) { button in
          VStack(alignment: .leading, spacing: 14) {
            ForEach(transfers) { debt($0, button).transition(.opacity) }
          }
        }
      }
      if !settled.unknown.isEmpty {
        Text(t("money.needRate", ["currencies": settled.unknown.joined(separator: ", ")]))
          .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
      }
      if plan.people.count > 1, !transfers.isEmpty {
        ShareLink(item: debts(settled.owed)) { more(.share, t("money.sendDebts")) }
          .buttonStyle(RowButton())
      }
      if !plan.readOnly {
        Button {
          router.form = .settle(plan)
        } label: {
          more(
            .coin,
            plan.details.settleCurrency.map { t("money.settleIn", ["currency": $0]) }
              ?? t(settled.spent.count > 1 ? "money.settleOne" : "money.converter"))
        }
        .buttonStyle(RowButton())
      }
    }
  }

  private func more(_ icon: TupaIcon, _ words: String) -> some View {
    HStack(spacing: 12) {
      TupaIconView(icon).frame(width: 22, height: 22)
      Text(words)
        .multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
      TupaIconView(.right).frame(width: 18, height: 18).foregroundStyle(.muted)
    }
    .font(tupaFont(15, .semibold, relativeTo: .subheadline))
    .frame(minHeight: TupaTokens.Size.touch).contentShape(.rect)
  }

  /// Who owes whom, for those who do not use Tupa. They would not know who “you” or “Me” is.
  private func debts(_ owed: [Transfer]) -> String {
    let name = { (id: String) -> String in
      let known = plan.trip.name(of: id)
      guard id == plan.me?.id, Face.isOwnWord(known), let own = account.user?.name, !own.isEmpty
      else { return known }
      return own
    }
    let lines = owed.map {
      t(
        "money.debt",
        [
          "from": name($0.from), "to": name($0.to),
          "amount": formats.money($0.minor, $0.currency),
        ])
    }
    return ([plan.trip.title] + lines).joined(separator: "\n")
  }

  /// Where the button goes, from a wide card to large words on a narrow one. An amount and a button
  /// never break.
  private enum SettleButton: CaseIterable { case besideBoth, besideAmount, below }

  private func debt(_ transfer: Transfer, _ place: SettleButton) -> some View {
    let names = Text(
      between(transfer.from, transfer.to, ["money.owes", "money.youOwe", "money.owesYou"])
    )
    .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
    let amount = Text(formats.money(transfer.minor, transfer.currency))
      .font(tupaFont(20, .bold, relativeTo: .title3)).monospacedDigit()
      .lineLimit(1).minimumScaleFactor(0.6)
    return HStack(spacing: 14) {
      HStack(spacing: -10) {
        face(transfer.from)
        face(transfer.to)
      }
      VStack(alignment: .leading, spacing: 4) {
        names
        if place == .besideAmount {
          HStack(spacing: 8) {
            amount
            Spacer(minLength: 0)
            settleButton(transfer)
          }
        } else {
          amount
        }
        if place == .below { settleButton(transfer, shrinks: true).padding(.top, 4) }
      }
      if place == .besideBoth {
        Spacer(minLength: 0)
        settleButton(transfer)
      }
    }
  }
  /// On a line of its own it gets smaller before it is wider than the page.
  @ViewBuilder private func settleButton(_ transfer: Transfer, shrinks: Bool = false) -> some View {
    if !plan.readOnly {
      Button {
        settle(transfer)
      } label: {
        Text(t("money.settle")).fixedSize(horizontal: !shrinks, vertical: true)
      }
      .font(tupaFont(15, .semibold, relativeTo: .subheadline))
      .glassCapsule()
    }
  }

  /// A sentence about two people, which speaks to the person who reads it: about others, about what
  /// they give, and about what they get.
  private func between(_ from: String, _ to: String, _ texts: [String]) -> String {
    let me = plan.me?.id
    return t(
      from == me ? texts[1] : to == me ? texts[2] : texts[0],
      ["from": plan.trip.name(of: from), "to": plan.trip.name(of: to)])
  }

  private func line(_ repaid: Repaid) -> some View {
    let amount = formats.money(repaid.minor, repaid.currency)
    return HStack(spacing: 14) {
      HStack(spacing: -10) {
        face(repaid.from)
        face(repaid.to)
      }
      withAmount {
        VStack(alignment: .leading, spacing: 4) {
          Text(
            between(
              repaid.from, repaid.to, ["money.repaidTo", "money.repaidByYou", "money.repaidToYou"])
          )
          .font(tupaFont(17, .semibold))
          Text(formats.relativeDay(repaid.day, in: plan.timeZone) ?? formats.day(repaid.day))
            .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
        }
        // On a narrow phone the amount gets smaller before a word of these comes apart.
        .frame(minWidth: 96, maxWidth: .infinity, alignment: .leading)
        Text(amount).fontWeight(.semibold).monospacedDigit()
          .lineLimit(1).minimumScaleFactor(0.6).layoutPriority(1)
      }
      if !plan.readOnly {
        Button {
          // It would still say that this is paid, and offer to undo it.
          toasts.hide()
          takeBack(repaid.payments)
        } label: {
          IconLabel(t("money.takeBack", ["amount": amount]), .close, size: 18)
            .frame(width: 44, height: 44).contentShape(.rect)
        }
        .foregroundStyle(.muted).buttonStyle(PressButton()).padding(.trailing, -13)
      }
    }
    .frame(minHeight: 58)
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
      let payments = try store.settle(
        transfer, in: plan.trip, on: Date.now.day(in: plan.timeZone))
      toasts.show(t("money.settledNow"), undoLabel: t("common.undo")) { takeBack(payments) }
    } catch {
      toasts.show(t("common.saveFailed"))
    }
  }
  private func takeBack(_ payments: [Payment]) {
    do {
      try store.takeBack(payments, in: plan.trip, on: Date.now.day(in: plan.timeZone))
    } catch {
      toasts.show(t("common.saveFailed"))
    }
  }

  /// What the person who reads owes of one expense, or among how many it is split.
  private func part(_ purchase: Purchase) -> String {
    if purchase.shares.count > 1,
      let own = purchase.shares.first(where: { $0.participant == plan.me?.id })
    {
      return t("money.yourShare", ["amount": formats.money(own.minor, purchase.currency)])
    }
    return t("money.split", ["count": purchase.shares.count])
  }

  private func row(_ expense: Expense) -> some View {
    let purchase = expense.purchase
    let detail = [
      plan.people.count < 2
        ? nil
        : purchase.payer.map {
          $0 == plan.me?.id
            ? t("money.paidByMe") : t("money.paidBy", ["name": plan.trip.name(of: $0)])
        },
      plan.people.count > 1 ? part(purchase) : nil,
    ].compactMap(\.self)
    return Button {
      router.form = .expense(plan, expense)
    } label: {
      withFace {
        if plan.people.count > 1, let payer = purchase.payer { face(payer) }
        withAmount {
          VStack(alignment: .leading, spacing: 4) {
            Text(purchase.title ?? "").font(tupaFont(17, .semibold))
            // What does not fit beside the first goes below it.
            ViewThatFits(in: .horizontal) {
              HStack(spacing: 12) { ForEach(detail, id: \.self) { Text($0) } }
              VStack(alignment: .leading, spacing: 4) { ForEach(detail, id: \.self) { Text($0) } }
                // Or a long amount would be cut off instead of taking the next line.
                .fixedSize(horizontal: false, vertical: true)
            }
            .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
            if !plan.papers(of: expense.id).isEmpty {
              TupaIconView(.receipt).frame(width: 18, height: 18).foregroundStyle(.muted)
                .accessibilityLabel(t("money.hasReceipt"))
            }
          }
          .multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
          Text(formats.money(purchase.totalMinor, purchase.currency))
            .fontWeight(.semibold).monospacedDigit()
            // An amount never breaks. The words beside it can.
            .lineLimit(1).minimumScaleFactor(0.6).layoutPriority(1)
        }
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
