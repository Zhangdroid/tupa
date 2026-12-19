import SwiftUI

struct MoneyView: View {
  @Binding var trip: Trip
  @ViewState private var editing: Expense?
  @ViewState private var showingNew = false
  @ViewState private var showingSettlement = false

  private var people: [Traveler] { trip.travelers }
  private var balances: [UUID: Decimal] {
    var result = Dictionary(uniqueKeysWithValues: people.map { ($0.id, Decimal.zero) })
    for expense in trip.expenses {
      guard !expense.participants.isEmpty else { continue }
      let share = expense.amount / Decimal(expense.participants.count)
      result[expense.payer, default: 0] += expense.amount
      for person in expense.participants {
        result[person, default: 0] -= expense.shares?[person.uuidString] ?? share
      }
    }
    return result
  }
  private var transfers: [(UUID, UUID, Decimal)] {
    var debtors = balances.filter { $0.value < 0 }.map { ($0.key, -$0.value) }.sorted {
      $0.1 > $1.1
    }
    var creditors = balances.filter { $0.value > 0 }.map { ($0.key, $0.value) }.sorted {
      $0.1 > $1.1
    }
    var result: [(UUID, UUID, Decimal)] = []
    while !debtors.isEmpty && !creditors.isEmpty {
      let amount = min(debtors[0].1, creditors[0].1)
      result.append((debtors[0].0, creditors[0].0, amount))
      debtors[0].1 -= amount
      creditors[0].1 -= amount
      if debtors[0].1 == 0 { debtors.removeFirst() }
      if creditors[0].1 == 0 { creditors.removeFirst() }
    }
    return result
  }
  private var total: Decimal {
    trip.expenses.filter { $0.title != "Settlement" }.reduce(0) { $0 + $1.amount }
  }

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 22) {
        HStack(alignment: .firstTextBaseline) {
          VStack(alignment: .leading, spacing: 4) {
            HStack {
              Glyph("money")
              Text("Trip spending").font(.custom("Tupa-Strong", size: 17))
            }
            Text(total.formatted(.currency(code: trip.currency))).font(
              .custom("Tupa-Display", size: 34))
          }
          Spacer()
          Button {
            showingNew = true
          } label: {
            Label("Add expense", systemImage: "plus")
          }
          .buttonStyle(.glassProminent)
        }
        if !transfers.isEmpty {
          VStack(alignment: .leading, spacing: 12) {
            Text("Settle up").font(.headline)
            ForEach(transfers.indices, id: \.self) { index in
              let transfer = transfers[index]
              HStack {
                Text("\(name(transfer.0)) pays \(name(transfer.1))")
                Spacer()
                Text(transfer.2.formatted(.currency(code: trip.currency))).monospacedDigit()
              }.font(.subheadline)
            }
            Button("Record settlement") { showingSettlement = true }
              .buttonStyle(.glass)
          }.padding().skySurface()
        }
        VStack(alignment: .leading, spacing: 12) {
          Text("Expenses").font(.headline)
          if trip.expenses.isEmpty {
            ContentUnavailableView(
              "No expenses yet", systemImage: "creditcard",
              description: Text("Add an expense to keep track of shared costs."))
          }
          ForEach(trip.expenses) { expense in
            Button {
              editing = expense
            } label: {
              HStack(spacing: 12) {
                Glyph("money", 25)
                VStack(alignment: .leading, spacing: 3) {
                  Text(expense.title).font(.headline).foregroundStyle(.primary)
                  Text("Paid by \(name(expense.payer)) · split \(expense.participants.count) ways")
                    .font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                Text(expense.amount.formatted(.currency(code: expense.currency))).font(
                  .subheadline.weight(.semibold)
                ).foregroundStyle(.primary)
              }.contentShape(Rectangle())
            }.buttonStyle(.plain).padding(.vertical, 5)
          }.onDelete { offsets in trip.expenses.remove(atOffsets: offsets) }
        }.padding(18).skySurface()
      }.padding()
    }
    .sheet(isPresented: $showingNew) { ExpenseForm(trip: $trip, expense: nil).sheetStyle() }
    .sheet(item: $editing) { expense in ExpenseForm(trip: $trip, expense: expense).sheetStyle() }
    .confirmationDialog(
      "Record a settlement", isPresented: $showingSettlement, titleVisibility: .visible
    ) {
      ForEach(transfers.indices, id: \.self) { index in
        let t = transfers[index]
        Button("\(name(t.0)) paid \(name(t.1)) · \(t.2.formatted(.currency(code: trip.currency)))")
        {
          trip.expenses.append(
            Expense(
              title: "Settlement", amount: t.2, payer: t.0, participants: [t.1],
              currency: trip.currency))
        }
      }
    }
  }
  private func name(_ id: UUID) -> String {
    people.first(where: { $0.id == id })?.name ?? "Traveler"
  }
}

private struct ExpenseForm: View {
  @Environment(\.dismiss) private var dismiss
  @Binding var trip: Trip
  let expense: Expense?
  @ViewState private var title = ""
  @ViewState private var amount = ""
  @ViewState private var payer = UUID()
  @ViewState private var participants: Set<UUID> = []
  @ViewState private var currency = ""
  private var parsed: Decimal { Decimal(string: amount) ?? 0 }
  var body: some View {
    NavigationStack {
      Form {
        TextField("Description", text: $title).tupaField()
        TextField("Amount", text: $amount).tupaField().keyboardType(.decimalPad)
        LabeledContent("Currency", value: trip.currency)
        Section("Paid by") {
          Picker("Traveler", selection: $payer) {
            ForEach(trip.travelers) { Text($0.name).tag($0.id) }
          }
        }
        Section("Split between") {
          ForEach(trip.travelers) { person in
            Toggle(
              person.name,
              isOn: Binding(
                get: { participants.contains(person.id) },
                set: { on in
                  if on { participants.insert(person.id) } else { participants.remove(person.id) }
                }))
          }
        }
        if !participants.isEmpty && parsed > 0 {
          Text(
            "Each pays \((parsed / Decimal(participants.count)).formatted(.currency(code: currency.isEmpty ? trip.currency : currency)))"
          )
        }
      }
      .scrollContentBackground(.hidden).navigationTitle(
        expense == nil ? "New expense" : "Edit expense"
      )
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          Button("Save", action: save).disabled(
            title.trimmingCharacters(in: .whitespaces).isEmpty || parsed <= 0
              || participants.isEmpty || trip.travelers.isEmpty)
        }
      }
      .onAppear {
        if let expense {
          title = expense.title
          amount = NSDecimalNumber(decimal: expense.amount).stringValue
          payer = expense.payer
          participants = Set(expense.participants)
          currency = expense.currency
        } else {
          payer = trip.travelers.first?.id ?? UUID()
          participants = Set(trip.travelers.map(\.id))
          currency = trip.currency
        }
      }
    }
  }
  private func save() {
    let updated = Expense(
      id: expense?.id ?? UUID.v7(), title: title, amount: parsed, payer: payer,
      participants: Array(participants), date: expense?.date ?? .now,
      currency: currency.isEmpty ? trip.currency : currency.uppercased())
    if let index = trip.expenses.firstIndex(where: { $0.id == updated.id }) {
      trip.expenses[index] = updated
    } else {
      trip.expenses.append(updated)
    }
    dismiss()
  }
}
