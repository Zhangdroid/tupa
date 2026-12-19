import SwiftUI

private enum CaptureMode: String, CaseIterable, Identifiable {
  case flight = "Flight"
  case food = "Restaurant"
  case activity = "Activity"
  case lodging = "Lodging"
  case expense = "Expense"
  case idea = "Idea"
  var id: String { rawValue }
  var symbol: String {
    switch self {
    case .flight: "airplane"
    case .food: "fork.knife"
    case .activity: "sparkles"
    case .lodging: "bed.double"
    case .expense: "creditcard"
    case .idea: "lightbulb"
    }
  }
}

struct CaptureView: View {
  @Binding var trip: Trip
  var initial: Stop? = nil
  var asIdea: Bool = false
  @Environment(\.dismiss) private var dismiss
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @StateObject private var dictation = Dictation()
  @ViewState private var mode: CaptureMode = .activity
  @ViewState private var text = ""
  @ViewState private var title = ""
  @ViewState private var location = ""
  @ViewState private var notes = ""
  @ViewState private var flightNumber = ""
  @ViewState private var amount = ""
  @ViewState private var date = Date()
  @ViewState private var checkout: Date?
  @ViewState private var showEditor = false
  @ViewState private var exampleIndex = 0
  @ViewState private var error: String?
  @ViewState private var flightLookupMessage: String?
  @ViewState private var lookingUpFlight = false
  private let examples = [
    "Dinner at a little place near the river", "Visit the art museum Saturday morning",
    "UA 837 to Tokyo on June 12", "Hotel in Kyoto for three nights",
  ]

  init(trip: Binding<Trip>, initial: Stop? = nil, asIdea: Bool = false, day: Date? = nil) {
    _checkout = State(initialValue: initial?.end)
    _trip = trip
    self.initial = initial
    self.asIdea = asIdea
    _mode = State(
      initialValue: asIdea ? .idea : (CaptureMode(rawValue: initial?.kind ?? "") ?? .activity))
    _title = State(initialValue: initial?.title ?? "")
    _location = State(initialValue: initial?.location ?? "")
    _notes = State(initialValue: initial?.notes ?? "")
    _date = State(initialValue: initial?.date ?? day ?? trip.wrappedValue.start)
    _showEditor = State(initialValue: initial != nil)
  }

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: 22) {
          VStack(alignment: .leading, spacing: 10) {
            Text("Add to this trip").font(.system(.largeTitle, design: .serif, weight: .semibold))
          }
          if !showEditor {
            HStack(alignment: .bottom, spacing: 10) {
              TextField(
                dictation.isListening ? "Listening…" : examples[exampleIndex], text: $text,
                axis: .vertical
              )
              .lineLimit(3...7).padding(14).glassEffect(.regular, in: .rect(cornerRadius: 18))
              .onChange(of: text) { _, value in if !value.isEmpty { title = value } }
              Button {
                Task {
                  if dictation.isListening {
                    dictation.stop()
                    text = dictation.transcript
                  } else {
                    await dictation.start()
                  }
                }
              } label: {
                Image(systemName: dictation.isListening ? "stop.fill" : "mic.fill").font(.title3)
                  .frame(width: 48, height: 48)
              }.buttonStyle(.glassProminent).accessibilityLabel(
                dictation.isListening ? "Stop dictation" : "Dictate")
            }
          }
          if text.isEmpty && !showEditor {
            LazyVGrid(
              columns: [GridItem(.flexible()), GridItem(.flexible()), GridItem(.flexible())],
              spacing: 10
            ) {
              ForEach(CaptureMode.allCases) { item in
                Button {
                  choose(item)
                } label: {
                  VStack(spacing: 9) {
                    Image(systemName: item.symbol).font(.title3)
                    Text(
                      item == .idea
                        ? "Idea"
                        : item == .expense
                          ? "Expense"
                          : item == .flight
                            ? "Flight"
                            : item == .food ? "Food" : item == .lodging ? "Stay" : "Activity"
                    ).font(.caption.weight(.medium))
                  }
                  .frame(maxWidth: .infinity).padding(.vertical, 14).background(
                    .thinMaterial, in: RoundedRectangle(cornerRadius: 17))
                }.buttonStyle(.plain)
              }
            }
          }
          if !text.isEmpty && !showEditor {
            Button("Review details") {
              withAnimation(reduceMotion ? nil : .snappy) {
                inferMode()
                title = text
                showEditor = true
              }
            }.buttonStyle(.borderedProminent)
          }
          if showEditor { editor }
        }.padding(20).padding(.bottom, 32)
      }
      .background(Color.clear)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) {
          Button("Cancel") {
            dictation.stop()
            dismiss()
          }
        }
        ToolbarItem(placement: .topBarTrailing) {
          if showEditor {
            Button(initial == nil ? "Add" : "Save") { save() }.fontWeight(.semibold).disabled(
              title.trimmingCharacters(in: .whitespaces).isEmpty && mode != .expense)
          }
        }
      }
      .alert(
        "Couldn’t save",
        isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })
      ) {
        Button("OK", role: .cancel) {}
      } message: {
        Text(error ?? "Please try again.")
      }
      .onChange(of: dictation.transcript) { _, next in if !next.isEmpty { text = next } }
      .onDisappear { dictation.stop() }
      .task {
        guard !reduceMotion else { return }
        while !Task.isCancelled {
          try? await Task.sleep(for: .seconds(4))
          guard !Task.isCancelled else { return }
          withAnimation(.easeInOut(duration: 0.25)) {
            exampleIndex = (exampleIndex + 1) % examples.count
          }
        }
      }
    }
  }

  private var editor: some View {
    VStack(alignment: .leading, spacing: 16) {
      HStack(spacing: 8) {
        ForEach(CaptureMode.allCases) { item in
          Button {
            withAnimation(reduceMotion ? nil : .snappy) { mode = item }
          } label: {
            Image(systemName: item.symbol).frame(width: 38, height: 38).background(
              mode == item ? Color.accentColor.opacity(0.18) : Color.secondary.opacity(0.1),
              in: Circle())
          }.accessibilityLabel(item.rawValue).accessibilityAddTraits(
            mode == item ? .isSelected : [])
        }
      }
      TextField(mode == .expense ? "What was it for?" : "Name", text: $title).font(.title3)
      if mode == .expense {
        TextField("Amount", text: $amount).keyboardType(.decimalPad)
      } else if mode == .flight {
        TextField("Flight number", text: $flightNumber).textInputAutocapitalization(.characters)
          .autocorrectionDisabled()
        Button {
          Task { await lookupFlight() }
        } label: {
          HStack {
            if lookingUpFlight { ProgressView() }
            Text(lookingUpFlight ? "Looking up flight…" : "Look up flight")
          }
        }.buttonStyle(.bordered)
        if let flightLookupMessage {
          Text(flightLookupMessage).font(.caption).foregroundStyle(.secondary)
        }
      }
      if mode != .flight && mode != .expense { TextField("Location", text: $location) }
      DatePicker(
        mode == .lodging ? "Check-in" : "Date", selection: $date,
        displayedComponents: [.date, .hourAndMinute])
      if mode == .lodging {
        let next = trip.calendar.date(byAdding: .day, value: 1, to: date) ?? date
        DatePicker(
          "Check-out",
          selection: Binding(get: { max(checkout ?? next, next) }, set: { checkout = $0 }),
          in: next..., displayedComponents: .date)
      }
      TextField("Notes", text: $notes, axis: .vertical).lineLimit(2...5)
      if let error { Text(error).font(.footnote).foregroundStyle(.red) }
    }.textFieldStyle(.roundedBorder).padding(16).background(
      .regularMaterial, in: RoundedRectangle(cornerRadius: 22))
  }

  private func choose(_ item: CaptureMode) {
    dictation.stop()
    withAnimation(reduceMotion ? nil : .snappy) {
      mode = item
      text = ""
      showEditor = true
      if item == .expense { date = Date() }
    }
  }
  private func inferMode() {
    let value = text.lowercased()
    if value.contains("ua ") || value.contains("flight") || value.contains("plane") {
      mode = .flight
    } else if value.contains("hotel") || value.contains("stay") {
      mode = .lodging
    } else if value.contains("dinner") || value.contains("restaurant") || value.contains("lunch") {
      mode = .food
    } else if value.contains("paid") || value.contains("$") || value.contains("expense") {
      mode = .expense
    }
  }
  private func save() {
    let name = title.trimmingCharacters(in: .whitespacesAndNewlines)
    if mode == .expense {
      guard let value = Decimal(string: amount.replacingOccurrences(of: ",", with: ".")), value > 0
      else {
        error = "Enter an amount greater than zero."
        return
      }
      guard let payer = trip.travelers.first?.id else {
        error = "Add a traveler first."
        return
      }
      trip.expenses.append(
        Expense(
          title: name.isEmpty ? "Expense" : name, amount: value, payer: payer,
          participants: trip.travelers.map(\.id), date: date, currency: trip.currency))
    } else {
      guard !name.isEmpty else {
        error = "Add a name before saving."
        return
      }
      let kind = mode == .flight ? "Flight" : mode.rawValue
      var stop = initial ?? Stop(title: name, date: date)
      stop.title = name
      stop.date = date
      stop.kind = kind
      stop.location = location
      stop.notes =
        mode == .flight && !flightNumber.isEmpty ? "\(flightNumber.uppercased())\n\(notes)" : notes
      stop.status = mode == .idea || asIdea ? "Maybe" : "Planned"
      stop.end =
        mode == .lodging
        ? max(checkout ?? date, trip.calendar.date(byAdding: .day, value: 1, to: date) ?? date)
        : nil
      if let initial {
        if let index = trip.items.firstIndex(where: { $0.id == initial.id }) {
          trip.items[index] = stop
        } else {
          trip.items.append(stop)
        }
      } else if mode == .idea || asIdea {
        trip.ideas.append(stop)
      } else {
        trip.items.append(stop)
      }
    }
    dismiss()
  }
  private func lookupFlight() async {
    let compact = flightNumber.uppercased().filter { $0.isLetter || $0.isNumber }
    guard compact.count >= 3 else {
      flightLookupMessage = "Enter an airline code and flight number."
      return
    }
    lookingUpFlight = true
    defer { lookingUpFlight = false }
    var components = URLComponents(string: "https://tupa.one/api/flights/lookup")
    components?.queryItems = [
      URLQueryItem(name: "number", value: compact),
      URLQueryItem(name: "date", value: Self.dayString(date)),
    ]
    guard let url = components?.url else {
      flightLookupMessage = "Flight lookup is unavailable."
      return
    }
    do {
      let (data, _) = try await URLSession.shared.data(from: url)
      let answer = try JSONDecoder().decode(PrivateFlightResponse.self, from: data)
      guard let leg = answer.flights.first else {
        flightLookupMessage = "No matching flight was found. You can still add it manually."
        return
      }
      flightNumber = "\(leg.carrier) \(leg.number)"
      location = "\(leg.from.city ?? leg.from.name) → \(leg.to.city ?? leg.to.name)"
      title = "Flight \(flightNumber): \(leg.from.code) to \(leg.to.code)"
      flightLookupMessage = "Route found: \(location)"
    } catch {
      flightLookupMessage = "Flight lookup is unavailable. You can add the flight manually."
    }
  }
  private static func dayString(_ date: Date) -> String {
    let formatter = DateFormatter()
    formatter.calendar = Calendar(identifier: .gregorian)
    formatter.dateFormat = "yyyy-MM-dd"
    return formatter.string(from: date)
  }
}

private struct PrivateFlightResponse: Decodable { var flights: [PrivateFlightLeg] }
private struct PrivateFlightLeg: Decodable {
  var carrier: String
  var number: String
  var from: PrivateFlightEnd
  var to: PrivateFlightEnd
}
private struct PrivateFlightEnd: Decodable {
  var code: String
  var name: String
  var city: String?
}
