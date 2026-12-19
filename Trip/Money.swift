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
        HStack(alignment: .center) {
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
            ActionLine("plus", 25).frame(width: 30, height: 30)
          }
          .buttonStyle(.glass).buttonBorderShape(.circle).accessibilityLabel("Add expense")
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
    .sheet(isPresented: $showingNew) {
      ExpenseForm(trip: $trip, expense: nil).sheetStyle().preferredColorScheme(.dark)
    }
    .sheet(item: $editing) { expense in
      ExpenseForm(trip: $trip, expense: expense).sheetStyle().preferredColorScheme(.dark)
    }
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
      ScrollView {
        VStack(alignment: .leading, spacing: 22) {
          VStack(alignment: .leading, spacing: 8) {
            Text("AMOUNT").font(.system(size: 11, weight: .bold, design: .rounded)).tracking(1.4)
              .foregroundStyle(.secondary)
            HStack(alignment: .firstTextBaseline, spacing: 8) {
              Text(currency.isEmpty ? trip.currency : currency).font(
                .custom("Tupa-Strong", size: 17)
              ).foregroundStyle(.secondary)
              TextField("0", text: $amount).font(.custom("Tupa-Display", size: 46)).keyboardType(
                .decimalPad
              ).accessibilityLabel("Amount")
            }
            Rectangle().fill(.primary.opacity(0.1)).frame(height: 1)
          }
          VStack(alignment: .leading, spacing: 9) {
            Text("DESCRIPTION").font(.system(size: 11, weight: .bold, design: .rounded)).tracking(
              1.3
            ).foregroundStyle(.secondary)
            TextField("What was this for?", text: $title).tupaField()
          }
          VStack(alignment: .leading, spacing: 11) {
            Text("PAID BY").font(.system(size: 11, weight: .bold, design: .rounded)).tracking(1.3)
              .foregroundStyle(.secondary)
            ScrollView(.horizontal, showsIndicators: false) {
              HStack(spacing: 12) {
                ForEach(trip.travelers) { person in
                  Button {
                    payer = person.id
                  } label: {
                    VStack(spacing: 6) {
                      PersonAvatar(
                        name: person.name, emoji: person.emoji, photo: person.photo, size: 48
                      )
                      .overlay(
                        Circle().stroke(
                          payer == person.id ? Color.accentColor : .clear, lineWidth: 2.5
                        ).padding(-3))
                      Text(person.name).font(.custom("Tupa-Text", size: 12)).foregroundStyle(
                        payer == person.id ? .primary : .secondary
                      ).lineLimit(1)
                    }.frame(width: 64)
                  }.buttonStyle(.plain).accessibilityAddTraits(
                    payer == person.id ? .isSelected : [])
                }
              }.padding(.vertical, 4)
            }
          }
          VStack(alignment: .leading, spacing: 11) {
            HStack {
              Text("SPLIT BETWEEN").font(.system(size: 11, weight: .bold, design: .rounded))
                .tracking(1.3).foregroundStyle(.secondary)
              Spacer()
              Text("\(participants.count) people").font(.custom("Tupa-Text", size: 13))
                .foregroundStyle(.secondary)
            }
            VStack(spacing: 0) {
              ForEach(trip.travelers) { person in
                Button {
                  if participants.contains(person.id) {
                    participants.remove(person.id)
                  } else {
                    participants.insert(person.id)
                  }
                } label: {
                  HStack(spacing: 11) {
                    PersonAvatar(
                      name: person.name, emoji: person.emoji, photo: person.photo, size: 34)
                    Text(person.name).font(.custom("Tupa-Text", size: 16)).foregroundStyle(.primary)
                    Spacer()
                    Image(
                      systemName: participants.contains(person.id)
                        ? "checkmark.circle.fill" : "circle"
                    )
                    .font(.title3).foregroundStyle(
                      participants.contains(person.id)
                        ? Color.accentColor : Color.secondary.opacity(0.4))
                  }.frame(minHeight: 52).contentShape(Rectangle())
                }.buttonStyle(.plain)
                if person.id != trip.travelers.last?.id { Divider().padding(.leading, 45) }
              }
            }.padding(.horizontal, 14).glassEffect(.regular, in: .rect(cornerRadius: 20))
            if !participants.isEmpty && parsed > 0 {
              let hasCustomSplit =
                expense.map {
                  Set($0.participants) == participants && $0.amount == parsed && $0.shares != nil
                } ?? false
              Text(
                hasCustomSplit
                  ? "Existing custom split retained"
                  : "About \((parsed / Decimal(participants.count)).formatted(.currency(code: currency.isEmpty ? trip.currency : currency))) each"
              )
              .font(.custom("Tupa-Text", size: 14)).foregroundStyle(.secondary)
            }
          }
        }.padding(22).padding(.bottom, 20)
      }
      .background(Color.clear)
      .navigationTitle(expense == nil ? "New expense" : "Edit expense")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("Cancel", systemImage: "xmark") { dismiss() }
        }
        ToolbarItem(placement: .confirmationAction) {
          Button("Save", action: save).fontWeight(.semibold).disabled(
            title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || parsed <= 0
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
      currency: currency.isEmpty ? trip.currency : currency.uppercased(),
      shares: expense.map { old in
        Set(old.participants) == participants && old.amount == parsed ? old.shares : nil
      } ?? nil)
    if let index = trip.expenses.firstIndex(where: { $0.id == updated.id }) {
      trip.expenses[index] = updated
    } else {
      trip.expenses.append(updated)
    }
    dismiss()
  }
}
