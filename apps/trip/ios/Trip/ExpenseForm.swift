import SwiftUI
import TripCore
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI

/// Changes an expense, or adds what a plan has cost. Other new ones come from `AddSheet`.
struct ExpenseForm: View {
  let plan: TripPlan
  let expense: Expense?
  @Environment(RecordStore.self) private var store
  @Environment(Toasts.self) private var toasts
  @State private var title: String
  @State private var form: Layers<ExpenseValues>
  @State private var done = false
  private let name: String

  struct Left {
    let title: String
    let form: Layers<ExpenseValues>
  }

  init(plan: TripPlan, expense: Expense?, about: Stop?, left: Left? = nil) {
    (self.plan, self.expense) = (plan, expense)
    name = expense?.purchase.title ?? about?.title ?? ""
    _title = State(initialValue: left?.title ?? name)
    _form = State(
      initialValue: left?.form ?? Layers(ExpenseValues(plan, expense: expense, about: about)))
  }

  var body: some View {
    let locked = expense?.locked ?? false
    FormSheet(
      t(expense == nil ? "form.newExpense" : locked ? "nav.expense" : "form.editExpense"),
      labels: formLabels, locked: locked ? t("form.settledExpense") : nil,
      ready: form.values.isReady
        && !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
      keyboard: expense == nil ? .decimalPad : nil, save: save,
      delete: (expense?.id).map { id in { remove(id) } }
    ) {
      ExpenseFields(plan: plan, form: $form, title: $title, asks: expense == nil)
    }
    .modifier(
      SaysUnsaved(
        left: (form.isChanged || title != name) && !done ? Left(title: title, form: form) : nil))
  }

  private func save() throws -> String? {
    switch form.values.input(title: title) {
    case .failure(let problem): return problem.text
    case .success(let input):
      let undo = try store.saveExpense(input, in: plan.trip, before: expense)
      toasts.show(
        t(expense == nil ? "add.toMoney" : "common.saved"), undoLabel: t("common.undo")
      ) { try? undo() }
      done = true
      return nil
    }
  }

  private func remove(_ id: String) {
    do {
      let undo = try store.remove(id, from: plan.trip)
      done = true
      toasts.show(t("common.deleted"), undoLabel: t("common.undo")) { try? undo() }
    } catch {
      toasts.show(t("common.saveFailed"))
    }
  }
}

/// Everything about an expense. Its name is only here when it has no other place.
struct ExpenseFields: View {
  let plan: TripPlan
  @Binding var form: Layers<ExpenseValues>
  let title: Binding<String>?
  /// The amount takes the keyboard at once.
  let asks: Bool
  @FocusState private var typing: Bool

  init(
    plan: TripPlan, form: Binding<Layers<ExpenseValues>>, title: Binding<String>? = nil,
    asks: Bool = false
  ) {
    (self.plan, _form, self.title, self.asks) = (plan, form, title, asks)
  }

  private var minor: Int? { parseAmount(form[\.price], form[\.currency]) }

  var body: some View {
    Group {
      Section {
        HStack {
          TextField("", text: $form[\.price]).accessibilityLabel(t("form.amount"))
            .font(tupaFont(46, .bold, relativeTo: .largeTitle)).monospacedDigit()
            .keyboardType(.decimalPad).focused($typing)
            .background(alignment: .leading) {
              // Beside the cursor, not under it.
              Text(verbatim: "0").font(tupaFont(46, .bold, relativeTo: .largeTitle))
                .foregroundStyle(.muted).opacity(form[\.price].isEmpty ? 0.6 : 0)
                .padding(.leading, 7).accessibilityHidden(true)
            }
          CurrencyMenu(
            selection: $form[\.currency],
            likely: [plan.details.currency] + plan.expenses.map(\.purchase.currency))
        }
        if let title {
          TextField(t("form.expenseTitle"), text: title, prompt: hint("form.expenseExample"))
            .accessibilityLabel(t("form.expenseTitle"))
            .submitLabel(.done)
        }
        DatePicker(
          t("form.when"),
          selection: Binding(get: { form[\.day].date }, set: { form[\.day] = Day(utc: $0) }),
          displayedComponents: .date
        )
        .environment(\.timeZone, .gmt)
        .modifier(Took(on: form.isRead(\.day)))
      }
      if plan.people.count > 1 {
        Section {
          ScrollView(.horizontal) {
            HStack(spacing: 8) {
              ForEach(Array(plan.people.enumerated()), id: \.element.id) { index, person in
                payer(person, index)
              }
            }
            .padding(.vertical, 6)
          }
          .scrollIndicators(.hidden).softEnds()
          .sensoryFeedback(.selection, trigger: form[\.payer])
        } header: {
          FormCaption(t("form.payer"))
        }
        Section {
          ForEach(Array(plan.people.enumerated()), id: \.element.id) { index, person in
            share(person, index)
          }
        } header: {
          FormCaption(t("form.sharedBy"))
        } footer: {
          if let minor, !form[\.sharedBy].isEmpty {
            Text(t("form.each", ["amount": formats.money(minor / form[\.sharedBy].count, form[\.currency])]))
              .padding(.top, 4).contentTransition(.numericText())
              .animation(TupaTokens.Motion.lead, value: form[\.sharedBy].count)
          }
        }
      }
    }
    .onAppear { if asks { typing = true } }
  }

  private func payer(_ person: Person, _ index: Int) -> some View {
    let on = form[\.payer] == person.id
    return Button {
      form[\.payer] = person.id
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
    let on = form[\.sharedBy].contains(person.id)
    return Button {
      if on { form[\.sharedBy].remove(person.id) } else { form[\.sharedBy].insert(person.id) }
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
}

extension ExpenseValues {
  @MainActor init(_ plan: TripPlan, expense: Expense? = nil, about: Stop? = nil) {
    let known = expense?.purchase
    let price = about?.details.price
    self.init(
      price: known.map { amountText($0.totalMinor, $0.currency) }
        ?? price.map { amountText($0.minor, $0.currency) } ?? "",
      currency: known?.currency ?? price?.currency ?? plan.details.currency
        ?? preferences.homeCurrency,
      day: known?.day ?? about?.day ?? Date.now.day(in: plan.timeZone),
      payer: known?.payer ?? plan.me?.id ?? plan.people.first?.id ?? "",
      sharedBy: Set(
        known?.shares.map(\.participant) ?? about?.details.people ?? plan.people.map(\.id)))
  }

  var isReady: Bool { parseAmount(price, currency) != nil && !sharedBy.isEmpty }

  /// What to save, or what is wrong.
  @MainActor func input(title: String) -> Result<ExpenseInput, FormMistake> {
    guard let minor = parseAmount(price, currency) else {
      return .failure(FormMistake(text: t("error.amount", ["example": "1280"])))
    }
    if title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
      return .failure(FormMistake(text: t("error.expense")))
    }
    if sharedBy.isEmpty { return .failure(FormMistake(text: t("error.sharedBy"))) }
    return .success(
      ExpenseInput(
        title: title, minor: minor, currency: currency, day: day, payer: payer,
        sharedBy: Array(sharedBy)))
  }
}
