import SwiftUI
import TripCore
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI

struct ExpenseForm: View {
  let plan: TripPlan
  let expense: Expense?
  /// It is filled from a sentence, so nothing asks for the keyboard.
  private let isRead: Bool
  @Environment(RecordStore.self) private var store
  @Environment(Toasts.self) private var toasts
  @State private var amount: String
  @State private var currency: String
  @State private var title: String
  @State private var day: Date
  @State private var payer: String
  @State private var sharedBy: Set<String>
  @FocusState private var typing: Bool

  init(plan: TripPlan, expense: Expense?, about: Stop?, draft: ExpenseDraft? = nil) {
    isRead = draft != nil
    self.plan = plan
    self.expense = expense
    let known = expense?.purchase
    let price = about?.details.price ?? draft?.price
    _amount = State(
      initialValue: known.map { amountText($0.totalMinor, $0.currency) }
        ?? price.map { amountText($0.minor, $0.currency) } ?? "")
    _currency = State(
      initialValue: known?.currency ?? price?.currency ?? plan.details.currency
        ?? preferences.homeCurrency)
    _title = State(initialValue: known?.title ?? about?.title ?? draft?.title ?? "")
    _day = State(
      initialValue: (known?.day ?? about?.day ?? draft?.day ?? Date.now.day(in: plan.timeZone)).date
    )
    _payer = State(
      initialValue: known?.payer ?? draft?.payer ?? plan.me?.id ?? plan.people.first?.id ?? "")
    _sharedBy = State(
      initialValue: Set(
        known?.shares.map(\.participant) ?? draft?.sharedBy ?? plan.people.map(\.id)))
  }

  private var minor: Int? { parseAmount(amount, currency) }

  var body: some View {
    let locked = expense?.locked ?? false
    FormSheet(
      t(expense == nil ? "form.newExpense" : locked ? "nav.expense" : "form.editExpense"),
      labels: formLabels, locked: locked ? t("form.settledExpense") : nil,
      ready: minor != nil && !sharedBy.isEmpty
        && !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
      keyboard: expense == nil && !isRead ? .decimalPad : nil, save: save,
      delete: (expense?.id).map { id in { remove(id) } }
    ) {
      Section {
        HStack {
          TextField("", text: $amount).accessibilityLabel(t("form.amount"))
            .font(tupaFont(46, .bold, relativeTo: .largeTitle)).monospacedDigit()
            .keyboardType(.decimalPad).focused($typing)
            .background(alignment: .leading) {
              // Beside the cursor, not under it.
              Text(verbatim: "0").font(tupaFont(46, .bold, relativeTo: .largeTitle))
                .foregroundStyle(.muted).opacity(amount.isEmpty ? 0.6 : 0)
                .padding(.leading, 7).accessibilityHidden(true)
            }
          CurrencyMenu(
            selection: $currency,
            likely: [plan.details.currency] + plan.expenses.map(\.purchase.currency))
        }
        TextField(t("form.expenseTitle"), text: $title, prompt: hint("form.expenseExample"))
          .accessibilityLabel(t("form.expenseTitle"))
          .submitLabel(.done)
        DatePicker(t("form.when"), selection: $day, displayedComponents: .date)
          .environment(\.timeZone, .gmt)
      }
      if plan.people.count > 1 {
        Section(t("form.payer")) {
          ScrollView(.horizontal) {
            HStack(spacing: 8) {
              ForEach(Array(plan.people.enumerated()), id: \.element.id) { index, person in
                payer(person, index)
              }
            }
            .padding(.vertical, 6)
          }
          .scrollIndicators(.hidden).softEnds()
          .sensoryFeedback(.selection, trigger: payer)
        }
        Section {
          ForEach(Array(plan.people.enumerated()), id: \.element.id) { index, person in
            share(person, index)
          }
        } header: {
          Text(t("form.sharedBy"))
        } footer: {
          if let minor, !sharedBy.isEmpty {
            Text(t("form.each", ["amount": formats.money(minor / sharedBy.count, currency)]))
              .contentTransition(.numericText())
              .animation(TupaTokens.Motion.lead, value: sharedBy.count)
          }
        }
      }
    }
    .onAppear { if expense == nil, !isRead { typing = true } }
  }

  private func payer(_ person: Person, _ index: Int) -> some View {
    let on = payer == person.id
    return Button {
      payer = person.id
    } label: {
      VStack(spacing: 7) {
        Face(plan.trip.look(person), index: index, side: 48)
          .overlay { Circle().strokeBorder(.ink, lineWidth: 2.5).padding(-4).opacity(on ? 1 : 0) }
          .scaleEffect(on ? 1 : 0.92)
        Text(person.name).font(tupaFont(13, on ? .semibold : .regular, relativeTo: .caption))
          .foregroundStyle(on ? .ink : .muted).multilineTextAlignment(.center)
      }
      .frame(minWidth: 68)
      .animation(TupaTokens.Motion.lift, value: on)
    }
    .buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : [])
  }

  private func share(_ person: Person, _ index: Int) -> some View {
    let on = sharedBy.contains(person.id)
    return Button {
      if on { sharedBy.remove(person.id) } else { sharedBy.insert(person.id) }
    } label: {
      HStack(spacing: 12) {
        Face(plan.trip.look(person), index: index, side: 34).opacity(on ? 1 : 0.55)
        Text(person.name).foregroundStyle(on ? .ink : .muted)
        Spacer()
        ZStack {
          Circle().strokeBorder(.ink.opacity(0.4), lineWidth: 1.5)
          Circle().fill(.ink).scaleEffect(on ? 1 : 0.3).opacity(on ? 1 : 0)
          TupaIconView(.check).frame(width: 14).foregroundStyle(.onInk).opacity(on ? 1 : 0)
        }
        .frame(width: 24, height: 24)
      }
      .animation(TupaTokens.Motion.lift, value: on)
    }
    .buttonStyle(RowButton()).accessibilityAddTraits(on ? .isSelected : [])
    .sensoryFeedback(.selection, trigger: on)
  }

  private func save() throws -> String? {
    guard let minor else { return t("error.amount", ["example": "1280"]) }
    if title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return t("error.expense") }
    if sharedBy.isEmpty { return t("error.sharedBy") }
    try store.saveExpense(
      ExpenseInput(
        title: title, minor: minor, currency: currency, day: Day(utc: day), payer: payer,
        sharedBy: Array(sharedBy)),
      in: plan.trip, before: expense)
    return nil
  }

  private func remove(_ id: String) {
    do {
      let undo = try store.remove(id, from: plan.trip)
      toasts.show(t("common.deleted"), undoLabel: t("common.undo")) { try? undo() }
    } catch {
      toasts.show(t("common.saveFailed"))
    }
  }
}
