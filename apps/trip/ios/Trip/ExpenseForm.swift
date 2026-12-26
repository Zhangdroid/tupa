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

  init(plan: TripPlan, expense: Expense?, about: Stop?, refund: Int = 0, left: Left? = nil) {
    (self.plan, self.expense) = (plan, expense)
    name = expense?.purchase.title ?? about?.title ?? ""
    _title = State(initialValue: left?.title ?? name)
    _form = State(
      initialValue: left?.form ?? Layers(ExpenseValues(plan, expense: expense, about: about, refund: refund)))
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
    } below: {
      if let expense, !plan.readOnly || !plan.papers(of: expense.id).isEmpty {
        Section { Papers(plan: plan, of: expense.id, receipt: true) }
      }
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
      let undo = try store.remove(id, withPapersIn: plan)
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
  /// Money that came back has nothing else to say.
  let amountOnly: Bool
  @FocusState private var typing: Bool

  init(
    plan: TripPlan, form: Binding<Layers<ExpenseValues>>, title: Binding<String>? = nil,
    asks: Bool = false, amountOnly: Bool = false
  ) {
    (self.plan, _form, self.title, self.asks) = (plan, form, title, asks)
    self.amountOnly = amountOnly
  }

  /// What each of them pays, or what is wrong with it.
  private var status: String {
    let values = form.values
    guard let split = values.split else { return "" }
    if let problem = values.shareProblem { return problem }
    guard values.own == nil, let least = split.shares.map(\.minor).min() else { return "" }
    return t("form.each", ["amount": formats.money(least, values.currency)])
  }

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
        if !amountOnly {
          DatePicker(
            t("form.when"),
            selection: Binding(get: { form[\.day].date }, set: { form[\.day] = Day(utc: $0) }),
            displayedComponents: .date
          )
          .environment(\.timeZone, .gmt)
          .modifier(Took(on: form.isRead(\.day)))
        }
      }
      if plan.people.count > 1, !amountOnly {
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
            HStack {
              share(person, index)
              if form[\.own] != nil, form[\.sharedBy].contains(person.id) { amount(person) }
            }
          }
        } header: {
          FormCaption(t("form.sharedBy"))
        } footer: {
          HStack {
            Text(status).contentTransition(.numericText())
              .foregroundStyle(form.values.isShared || form[\.own] == nil ? .muted : .danger)
              .animation(TupaTokens.Motion.lead, value: status)
            Spacer()
            if form[\.own] != nil || form[\.sharedBy].count > 1 {
              Button(t(form[\.own] == nil ? "form.uneven" : "form.even")) {
                form[\.own] = form[\.own] == nil ? [:] : nil
              }
              .buttonStyle(PressButton()).font(tupaFont(15, .semibold)).foregroundStyle(.ink)
              .buttonWords().layoutPriority(1)
            }
          }
          .padding(.top, 4)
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

  /// Until someone has an amount of their own, it shows what the others leave.
  private func amount(_ person: Person) -> some View {
    let currency = form[\.currency]
    let rest = form.values.split?.shares.first { $0.participant == person.id }?.minor
    return TextField(
      t("form.shareOf", ["name": person.name]),
      text: Binding(
        get: { form[\.own]?[person.id] ?? "" },
        set: { text in
          var own = form[\.own] ?? [:]
          own[person.id] = text.isEmpty ? nil : text
          form[\.own] = own
        }),
      prompt: Text(verbatim: rest.map { amountText($0, currency) } ?? "0")
        .foregroundStyle(.muted)
    )
    .accessibilityLabel(t("form.shareOf", ["name": person.name]))
    .keyboardType(.decimalPad).multilineTextAlignment(.trailing).monospacedDigit()
    .frame(minWidth: 64, maxWidth: 110).cursorAtTheEnd()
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
  @MainActor init(
    _ plan: TripPlan, expense: Expense? = nil, about: Stop? = nil, refund: Int = 0
  ) {
    let known = expense?.purchase
    let price = about?.details.price
    self.init(
      price: known.map { amountText($0.totalMinor - refund, $0.currency) }
        ?? price.map { amountText($0.minor, $0.currency) } ?? "",
      currency: known?.currency ?? price?.currency ?? plan.details.currency
        ?? preferences.homeCurrency,
      day: known?.day ?? about?.day ?? Date.now.day(in: plan.timeZone),
      payer: known?.payer ?? plan.me?.id ?? plan.people.first?.id ?? "",
      sharedBy: Set(
        known?.shares.map(\.participant) ?? about?.details.people ?? plan.people.map(\.id)),
      own: known.flatMap { known in
        guard isUneven(known.shares) else { return nil }
        let texts = known.shares.map { ($0.participant, amountText($0.minor, known.currency)) }
        return Dictionary(texts) { $1 }
      })
  }

  var isReady: Bool { parseAmount(price, currency) != nil && isShared }
  /// Everything is with someone.
  var isShared: Bool { !sharedBy.isEmpty && (split?.left ?? 0) == 0 }
  @MainActor var shareProblem: String? {
    if sharedBy.isEmpty { return t("error.sharedBy") }
    guard let left = split?.left, left != 0 else { return nil }
    return t(left > 0 ? "form.left" : "form.over", ["amount": formats.money(abs(left), currency)])
  }

  /// What to save, or what is wrong.
  @MainActor func input(title: String) -> Result<ExpenseInput, FormMistake> {
    guard let minor = parseAmount(price, currency) else {
      return .failure(FormMistake(text: t("error.amount", ["example": "1280"])))
    }
    if title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
      return .failure(FormMistake(text: t("error.expense")))
    }
    if let problem = shareProblem { return .failure(FormMistake(text: problem)) }
    return .success(
      ExpenseInput(
        title: title, minor: minor, currency: currency, day: day, payer: payer,
        sharedBy: sharedBy.sorted(), own: ownShares))
  }
}
