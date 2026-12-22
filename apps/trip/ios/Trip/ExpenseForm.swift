import SwiftUI
import TripCore
import TupaRecords
import TupaTokens
import TupaUI

struct ExpenseForm: View {
  let plan: TripPlan
  let expense: Expense?
  @Environment(RecordStore.self) private var store
  @Environment(Toasts.self) private var toasts
  @State private var amount: String
  @State private var currency: String
  @State private var title: String
  @State private var day: Date
  @State private var payer: String
  @State private var sharedBy: Set<String>
  @FocusState private var typing: Bool

  init(plan: TripPlan, expense: Expense?, about: Stop?) {
    self.plan = plan
    self.expense = expense
    let known = expense?.purchase
    _amount = State(initialValue: known.map { amountText($0.totalMinor, $0.currency) } ?? "")
    _currency = State(initialValue: known?.currency ?? plan.details.currency ?? Self.home)
    _title = State(initialValue: known?.title ?? about?.title ?? "")
    _day = State(initialValue: (known?.day ?? about?.day ?? Date.now.day(in: plan.timeZone)).date)
    _payer = State(initialValue: known?.payer ?? plan.people.first?.id ?? "")
    _sharedBy = State(
      initialValue: Set(known?.shares.map(\.participant) ?? plan.people.map(\.id)))
  }

  private static var home: String { Locale.current.currency?.identifier ?? "USD" }
  private var currencies: [String] {
    var seen: Set<String> = []
    return ([currency, plan.details.currency, Self.home] + plan.expenses.map(\.purchase.currency)
      + ["USD", "EUR"]).compactMap(\.self).filter { seen.insert($0).inserted }
  }
  private var minor: Int? { parseAmount(amount, currency) }

  var body: some View {
    let locked = expense?.locked ?? false
    FormSheet(
      t(expense == nil ? "form.newExpense" : locked ? "nav.expense" : "form.editExpense"),
      labels: formLabels, locked: locked ? t("form.settledExpense") : nil, save: save,
      delete: (expense?.id).map { id in { remove(id) } }
    ) {
      Section {
        HStack {
          TextField(t("form.amount"), text: $amount, prompt: Text(verbatim: "0").foregroundStyle(Color.muted))
            .font(tupaFont(40, .bold, relativeTo: .largeTitle)).monospacedDigit()
            .keyboardType(.decimalPad).focused($typing)
          Picker(t("form.money"), selection: $currency) {
            ForEach(currencies, id: \.self) { Text($0).tag($0) }
          }
          .labelsHidden()
        }
        TextField(t("form.expenseTitle"), text: $title, prompt: hint("form.expenseExample"))
          .submitLabel(.done)
        DatePicker(t("form.when"), selection: $day, displayedComponents: .date)
          .environment(\.timeZone, .gmt)
      }
      if plan.people.count > 1 {
        Section {
          Picker(t("form.payer"), selection: $payer) {
            ForEach(plan.people) { Text($0.name).tag($0.id) }
          }
        }
        Section {
          ForEach(plan.people) { person in
            Toggle(
              person.name,
              isOn: Binding(
                get: { sharedBy.contains(person.id) },
                set: { on in
                  if on { sharedBy.insert(person.id) } else { sharedBy.remove(person.id) }
                }))
          }
        } header: {
          Text(t("form.sharedBy"))
        } footer: {
          if let minor, !sharedBy.isEmpty {
            Text(t("form.each", ["amount": formats.money(minor / sharedBy.count, currency)]))
          }
        }
      }
    }
    .onAppear { if expense == nil { typing = true } }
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
