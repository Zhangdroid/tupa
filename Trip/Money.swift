import SwiftUI

struct MoneyView: View {
  @Binding var trip: Trip
  @ViewState private var editing: Expense?
  @ViewState private var showingNew = false
  @ViewState private var showingSettlement = false

  private var people: [Traveler] { trip.travelers }
  let profile: Profile
  @ViewState private var options = false
  @ViewState private var manual: RateRequest?
  @ViewState private var rateInput = ""
  @ViewState private var refreshing = false
  @Environment(\.accessibilityReduceMotion) private var reduce
  var body: some View {
    let ledger = Ledger(trip, profile)
    let transfers = ledger.transfers
    ScrollView {
      VStack(alignment: .leading, spacing: 22) {
        HStack(alignment: .center) {
          VStack(alignment: .leading, spacing: 4) {
            HStack {
              Glyph("money")
              Text("Trip spending").font(.custom("Tupa-Strong", size: 17))
            }
            ForEach(
              ledger.codes.isEmpty ? [trip.target(profile) ?? trip.currency] : ledger.codes,
              id: \.self
            ) { code in
              Text(
                (ledger.totals[code] ?? 0).formatted(.currency(code: code).presentation(.isoCode))
              ).font(.custom("Tupa-Display", size: 30)).lineLimit(1).minimumScaleFactor(0.6)
            }
          }
          Spacer()
          Button {
            showingNew = true
          } label: {
            ActionLine("plus", 25).frame(width: 30, height: 30)
          }
          .buttonStyle(.glass).buttonBorderShape(.circle).accessibilityLabel("Add expense")
        }
        VStack(alignment: .leading, spacing: 10) {
          Button {
            withAnimation(reduce ? nil : .smooth) { options.toggle() }
          } label: {
            HStack {
              ActionLine("coin", 19)
              Text(
                trip.target(profile).map { "Settle in \($0)" } ?? "Settle in original currencies"
              ).font(.custom("Tupa-Strong", size: 15))
              Spacer()
              ActionLine(options ? "up" : "down", 16)
            }.frame(minHeight: 44).contentShape(Rectangle())
          }.buttonStyle(.plain)
          if options {
            SettlementOptions(
              selection: $trip.settleCurrency, fallback: profile.settleCurrency ?? "",
              allowReset: true)
          }
          if !ledger.missing.isEmpty {
            Text("Showing original amounts until all rates are available.").font(.footnote)
              .foregroundStyle(.secondary)
          }
          if options || !ledger.missing.isEmpty { rateList }
        }.padding(.horizontal, 16).padding(.vertical, 6).skySurface(22)
        if !transfers.isEmpty {
          VStack(alignment: .leading, spacing: 12) {
            Text("Settle up").font(.headline)
            ForEach(transfers.indices, id: \.self) { index in
              let transfer = transfers[index]
              HStack {
                Text("\(name(transfer.from)) pays \(name(transfer.to))")
                Spacer()
                Text(
                  transfer.amount.formatted(
                    .currency(code: transfer.currency).presentation(.isoCode))
                ).monospacedDigit()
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
              if !expense.isPayment { editing = expense }
            } label: {
              HStack(spacing: 12) {
                Glyph("money", 25)
                VStack(alignment: .leading, spacing: 3) {
                  Text(expense.title).font(.headline).foregroundStyle(.primary)
                  Text(
                    expense.isPayment
                      ? "\(name(expense.payer)) paid \(expense.participants.first.map(name) ?? "")"
                      : "Paid by \(name(expense.payer)) · split \(expense.participants.count) ways"
                  )
                  .font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                Text(
                  expense.amount.formatted(.currency(code: expense.currency).presentation(.isoCode))
                ).font(
                  .subheadline.weight(.semibold)
                ).foregroundStyle(.primary)
              }.contentShape(Rectangle())
            }.buttonStyle(.plain).padding(.vertical, 5)
              .contextMenu {
                Button("Delete", systemImage: "trash", role: .destructive) {
                  withAnimation(reduce ? nil : .smooth) {
                    trip.expenses.removeAll { $0.id == expense.id }
                  }
                }
              }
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
        Button(
          "\(name(t.from)) paid \(name(t.to)) · \(t.amount.formatted(.currency(code:t.currency).presentation(.isoCode)))"
        ) {
          trip.expenses.append(
            Expense(
              title: "Settlement", amount: t.amount, payer: t.from, participants: [t.to],
              currency: t.currency, settlement: true))
        }
      }
    }
  }
  private var rateList: some View {
    let requests = trip.requests(profile)
    return VStack(alignment: .leading, spacing: 8) {
      ForEach(requests) { request in
        Button {
          rateInput = ""
          manual = request
        } label: {
          HStack {
            VStack(alignment: .leading, spacing: 4) {
              Text("\(request.from) → \(request.to) · \(request.day)").font(
                .subheadline.weight(.semibold))
              if let quote = trip.rates?[request.id] {
                Text("\(quote.rate.formatted()) · \(quote.source) · \(quote.date)").font(.caption)
                  .foregroundStyle(.secondary)
              } else {
                Text("Enter rate").font(.caption)
              }
            }
            Spacer()
            ActionLine("edit", 17)
          }.frame(minHeight: 44).contentShape(Rectangle())
        }.buttonStyle(.plain)
      }
      if !requests.isEmpty {
        Button(refreshing ? "Checking rates…" : "Refresh rates", systemImage: "arrow.clockwise") {
          Task {
            refreshing = true
            defer { refreshing = false }
            for request in requests where trip.rates?[request.id]?.source != "Manual" {
              if let quote = await request.fetch(), trip.rates?[request.id]?.source != "Manual" {
                setRate(request, quote)
              }
            }
          }
        }.buttonStyle(.glass).disabled(refreshing)
      }
    }.alert(
      "Exchange rate",
      isPresented: Binding(get: { manual != nil }, set: { if !$0 { manual = nil } }),
      presenting: manual
    ) { request in
      TextField("Rate", text: $rateInput).keyboardType(.decimalPad)
      Button("Save") {
        if let value = Decimal(string: rateInput.replacingOccurrences(of: ",", with: ".")),
          value > 0
        {
          setRate(request, RateQuote(rate: value, date: request.day, source: "Manual"))
        }
      }
      Button("Cancel", role: .cancel) {}
    } message: { request in
      Text("How many \(request.to) for 1 \(request.from) on \(request.day)?")
    }
  }
  private func setRate(_ request: RateRequest, _ quote: RateQuote) {
    var rates = trip.rates ?? [:]
    rates[request.id] = quote
    trip.rates = rates
  }
  private func name(_ id: UUID) -> String {
    people.first(where: { $0.id == id })?.name ?? String(localized: "Traveler")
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
  @ViewState private var expenseDate = Date()
  @ViewState private var initialized = false
  private var parsed: Decimal {
    Decimal(string: amount.replacingOccurrences(of: ",", with: ".")) ?? 0
  }
  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: 22) {
          VStack(alignment: .leading, spacing: 8) {
            Text("AMOUNT").font(.system(size: 11, weight: .bold, design: .rounded)).tracking(1.4)
              .foregroundStyle(.secondary)
            HStack(alignment: .firstTextBaseline, spacing: 8) {
              CurrencyButton(code: $currency)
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
            DatePicker("Paid on", selection: $expenseDate, displayedComponents: .date).environment(
              \.timeZone, trip.calendar.timeZone)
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
        guard !initialized else { return }
        initialized = true
        if let expense {
          expenseDate = expense.date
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
      participants: Array(participants), date: expenseDate,
      currency: currency.isEmpty ? trip.currency : currency.uppercased(),
      settlement: false,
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
