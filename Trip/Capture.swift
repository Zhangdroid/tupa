import SwiftUI

private struct CaptureTagLayout: Layout {
  var horizontalSpacing: CGFloat = 8
  var verticalSpacing: CGFloat = 8

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let width = proposal.width ?? .infinity
    var x: CGFloat = 0
    var y: CGFloat = 0
    var rowHeight: CGFloat = 0
    for subview in subviews {
      let size = subview.sizeThatFits(ProposedViewSize(width: width, height: nil))
      if x > 0 && x + size.width > width {
        y += rowHeight + verticalSpacing
        x = 0
        rowHeight = 0
      }
      x += size.width + horizontalSpacing
      rowHeight = max(rowHeight, size.height)
    }
    return CGSize(width: width.isFinite ? width : x, height: y + rowHeight)
  }

  func placeSubviews(
    in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()
  ) {
    var x = bounds.minX
    var y = bounds.minY
    var rowHeight: CGFloat = 0
    for subview in subviews {
      let size = subview.sizeThatFits(ProposedViewSize(width: bounds.width, height: nil))
      if x > bounds.minX && x + size.width > bounds.maxX {
        y += rowHeight + verticalSpacing
        x = bounds.minX
        rowHeight = 0
      }
      subview.place(
        at: CGPoint(x: x, y: y), proposal: ProposedViewSize(width: size.width, height: size.height))
      x += size.width + horizontalSpacing
      rowHeight = max(rowHeight, size.height)
    }
  }
}

private enum CaptureMode: String, CaseIterable, Identifiable {
  case flight = "Flight"
  case food = "Restaurant"
  case activity = "Activity"
  case lodging = "Lodging"
  case expense = "Expense"
  case idea = "Idea"
  var id: String { rawValue }
  var label: String { Wording.kind(rawValue) }
  var short: String {
    switch self {
    case .food: String(localized: "Dinner")
    case .lodging: String(localized: "Stay")
    case .activity: String(localized: "Event")
    default: label
    }
  }
}

struct CaptureView: View {
  @Binding var trip: Trip
  var initial: Stop? = nil
  var asIdea: Bool = false
  private let selectedDay: Date?
  @Environment(\.tripNow) private var now
  @Environment(\.dismiss) private var dismiss
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @StateObject private var dictation = Dictation()
  @ViewState private var mode: CaptureMode = .activity
  @ViewState private var text = ""
  @ViewState private var title = ""
  @ViewState private var location = ""
  @ViewState private var selectedPlace: PlaceSuggestion?
  @FocusState private var lookingForPlace: Bool
  @Environment(\.scenePhase) private var scenePhase
  @ViewState private var notes = ""
  @ViewState private var flightNumber = ""
  @ViewState private var amount = ""
  @ViewState private var price = ""
  @ViewState private var priceCurrency: String?
  /// Who the plan is for; empty means everyone.
  @ViewState private var who: Set<UUID> = []
  @ViewState private var currency: String?
  @ViewState private var date = Date()
  @ViewState private var checkout: Date?
  @ViewState private var showEditor = false
  @ViewState private var exampleIndex = 0
  @ViewState private var error: String?
  @ViewState private var flightLookupMessage: String?
  @ViewState private var lookingUpFlight = false
  private let examples = [
    String(localized: "Dinner with Mia · $85"), String(localized: "Museum visit at 10 AM"),
    String(localized: "UA 837 to Tokyo on June 12"),
    String(localized: "Hotel in Kyoto for three nights"),
  ]

  init(trip: Binding<Trip>, initial: Stop? = nil, asIdea: Bool = false, day: Date? = nil) {
    selectedDay = day
    _status = State(initialValue: initial?.status.capitalized ?? "Planned")
    _checkout = State(initialValue: initial?.end)
    _trip = trip
    self.initial = initial
    self.asIdea = asIdea
    _mode = State(
      initialValue: asIdea ? .idea : (CaptureMode(rawValue: initial?.kind ?? "") ?? .activity))
    _title = State(initialValue: initial?.title ?? "")
    _location = State(initialValue: initial?.location ?? "")
    _notes = State(initialValue: initial?.notes ?? "")
    _flightNumber = State(initialValue: initial?.number ?? "")
    _price = State(initialValue: initial?.price.map { "\($0)" } ?? "")
    _priceCurrency = State(initialValue: initial?.priceCurrency)
    _who = State(initialValue: Set(initial?.who ?? []))
    _date = State(initialValue: initial?.date ?? day ?? trip.wrappedValue.start)
    _showEditor = State(initialValue: initial != nil)
  }

  @ViewState private var hint = ""
  @ViewState private var status = "Planned"
  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: 14) {
          if showEditor {
            editor.transition(.opacity.combined(with: .offset(x: reduceMotion ? 0 : 15)))
          } else {
            composer.transition(.opacity.combined(with: .offset(x: reduceMotion ? 0 : -15)))
          }
        }.padding(.horizontal, 16).padding(.top, 4).padding(.bottom, 24)
      }
      .scrollDismissesKeyboard(.interactively)
      .navigationTitle(showEditor ? mode.label : String(localized: "Add to trip"))
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) {
          Button {
            dictation.cancel()
            if showEditor && initial == nil {
              withAnimation(reduceMotion ? nil : .smooth(duration: 0.3)) {
                showEditor = false
                error = nil
              }
            } else {
              dismiss()
            }
          } label: {
            ActionLine(showEditor && initial == nil ? "back" : "close")
          }
          .accessibilityLabel(showEditor && initial == nil ? "Back" : "Close")
        }
        ToolbarItem(placement: .confirmationAction) {
          if showEditor {
            Button(initial == nil ? "Add" : "Save") { save() }.disabled(
              title.trimmingCharacters(in: .whitespaces).isEmpty && mode != .expense)
          }
        }
      }
      .alert(
        "Add to trip",
        isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })
      ) {
        Button("OK", role: .cancel) {}
      } message: {
        Text(error ?? String(localized: "Please try again."))
      }
      .onChange(of: dictation.transcript) { _, next in if !next.isEmpty { text = next } }
      .onChange(of: dictation.failure) { _, message in if let message { error = message } }
      .onDisappear { dictation.cancel() }
      .onChange(of: scenePhase) { _, phase in if phase == .background { dictation.cancel() } }
    }
  }

  private var composer: some View {
    VStack(alignment: .leading, spacing: 12) {
      VStack(alignment: .leading, spacing: 8) {
        TextField(
          "Add a plan or an expense", text: $text,
          prompt: Text(dictation.isListening ? "Listening…" : hint).foregroundColor(.secondary),
          axis: .vertical
        )
        .font(.custom("Tupa-Text", size: 20)).lineLimit(3...7).allowsHitTesting(
          !dictation.busy && !dictation.isListening
        )
        .task(id: reduceMotion || !text.isEmpty || dictation.isListening) {
          guard !reduceMotion, text.isEmpty, !dictation.isListening else {
            hint = examples[0]
            return
          }
          do {
            while !Task.isCancelled {
              let sample = examples[exampleIndex]
              hint = ""
              for ch in sample {
                try await Task.sleep(for: .milliseconds(36))
                hint.append(ch)
              }
              try await Task.sleep(for: .milliseconds(1450))
              exampleIndex = (exampleIndex + 1) % examples.count
            }
          } catch {}
        }
        HStack {
          if dictation.busy {
            ProgressView().controlSize(.small)
            Text("Transcribing…").font(.footnote).foregroundStyle(.secondary)
          } else if let language = dictation.language {
            Menu {
              ForEach(
                dictation.choices
                  + ["en", "zh", "ja", "ko", "de", "fr", "es"].filter {
                    !dictation.choices.contains($0)
                  }, id: \.self
              ) { code in
                Button(Locale.current.localizedString(forLanguageCode: code) ?? code) {
                  dictation.retry(as: code)
                }
              }
            } label: {
              HStack(spacing: 5) {
                Image(systemName: "waveform")
                Text(Locale.current.localizedString(forLanguageCode: language) ?? language)
                ActionLine("down", 12)
              }.font(.footnote).frame(minHeight: 44)
            }.accessibilityHint("Transcribe the recording in another language")
          } else if dictation.isListening {
            Image(systemName: "waveform").symbolEffect(
              .variableColor.iterative, options: .repeating, isActive: !reduceMotion)
            if !text.isEmpty { Text("Listening…").font(.footnote) }
          }
          Spacer()
          Button {
            Task {
              if dictation.isListening {
                dictation.stop()
              } else {
                await dictation.start(
                  keeping: text,
                  hints: trip.places.map(\.name) + (trip.items + trip.ideas).map(\.title))
              }
            }
          } label: {
            ZStack {
              if dictation.isListening {
                RoundedRectangle(cornerRadius: 4).fill(.red).frame(width: 15, height: 15)
                  .transition(.scale.combined(with: .opacity))
              } else {
                ActionLine("mic", 22).foregroundStyle(.primary)
                  .transition(.scale.combined(with: .opacity))
              }
            }.frame(width: 30, height: 30)
          }.buttonStyle(.glass).buttonBorderShape(.circle)
            .frame(minWidth: 44, minHeight: 44)
            .animation(reduceMotion ? nil : .smooth(duration: 0.22), value: dictation.isListening)
            .disabled(dictation.busy).accessibilityLabel(
              dictation.isListening ? "Stop dictation" : "Dictate")
          if !dictation.busy && !dictation.isListening
            && !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
          {
            Button {
              review(nil)
            } label: {
              ActionLine("arrowRight", 23).foregroundStyle(.black).frame(width: 30, height: 30)
            }
            .buttonStyle(.glassProminent).tint(.white).buttonBorderShape(.circle)
            .accessibilityLabel(
              "Review details")
          }
        }
      }.padding(14).glassEffect(.regular, in: .rect(cornerRadius: 22))
      if !dictation.busy && !dictation.isListening && !ActivityIntent(text).query.isEmpty {
        ActivityPlaces(trip: trip, input: text) { place in review(place) }
      }
      CaptureTagLayout(horizontalSpacing: 8, verticalSpacing: 2) {
        ForEach(CaptureMode.allCases) { item in
          Button {
            choose(item)
          } label: {
            HStack(spacing: 6) {
              Glyph(item.rawValue, 19)
              Text(item.short).font(.custom("Tupa-Strong", size: 15))
                .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.horizontal, 12).frame(minHeight: 35).glassEffect(
              .regular.interactive(), in: .capsule
            )
            .frame(minHeight: 44).contentShape(Capsule())
          }.buttonStyle(.plain)
            .accessibilityLabel(item.rawValue)
            .disabled(dictation.busy || dictation.isListening)
        }
      }
    }
  }

  private var editor: some View {
    VStack(alignment: .leading, spacing: 14) {
      if initial == nil {
        HStack(spacing: 4) {
          ForEach(CaptureMode.allCases) { item in
            Button {
              withAnimation(reduceMotion ? nil : .snappy) { mode = item }
            } label: {
              Glyph(item.rawValue, 23).frame(maxWidth: .infinity, minHeight: 44).contentShape(
                Circle()
              )
              .background { if mode == item { Circle().fill(.primary.opacity(0.10)) } }
            }.buttonStyle(.plain).accessibilityLabel(item.rawValue).accessibilityAddTraits(
              mode == item ? .isSelected : [])
          }
        }
      }
      if mode == .flight {
        HStack {
          TextField("Flight number", text: $flightNumber).textInputAutocapitalization(.characters)
            .autocorrectionDisabled().tupaField()
          Button {
            Task { await lookupFlight() }
          } label: {
            if lookingUpFlight { ProgressView() } else { ActionLine("search", 22) }
          }.buttonStyle(.glass).buttonBorderShape(.circle).controlSize(.large).disabled(
            lookingUpFlight
          ).accessibilityLabel("Look up flight")
        }
        if let flightLookupMessage {
          Text(flightLookupMessage).font(.footnote).foregroundStyle(.secondary)
        }
      }
      TextField(mode == .expense ? "Description" : "Name", text: $title).tupaField()
      if mode == .expense {
        HStack {
          CurrencyButton(code: Binding(get: { currency ?? trip.currency }, set: { currency = $0 }))
          TextField("Amount", text: $amount).keyboardType(.decimalPad)
        }.tupaField()
      } else if mode != .flight {
        HStack(spacing: 10) {
          ActionLine("pin", 18).foregroundStyle(.secondary)
          TextField("Location", text: $location, axis: .vertical).lineLimit(1...3)
            .autocorrectionDisabled().focused($lookingForPlace)
            .onChange(of: location) { _, value in
              if value != selectedPlace?.label { selectedPlace = nil }
            }
          if !location.isEmpty {
            Button {
              location = ""
              lookingForPlace = true
            } label: {
              ActionLine("close", 16).frame(width: 32, height: 32)
            }.accessibilityLabel("Clear location")
          }
        }.tupaField()
        if lookingForPlace && !location.isEmpty && selectedPlace == nil {
          ActivityPlaces(trip: trip, input: location, addressMode: true) { place in apply(place) }
        } else if location.isEmpty && !ActivityIntent(title).query.isEmpty {
          ActivityPlaces(trip: trip, input: title) { place in apply(place) }
        }
      }
      VStack(spacing: 10) {
        DatePicker(selection: $date, displayedComponents: .date) {
          Label {
            Text(mode == .lodging ? "Check-in" : "Day")
          } icon: {
            ActionLine("calendar")
          }
        }
        Divider()
        DatePicker(selection: $date, displayedComponents: .hourAndMinute) {
          Label {
            Text("Time")
          } icon: {
            ActionLine("clock")
          }
        }
        if mode == .lodging {
          let next = trip.calendar.date(byAdding: .day, value: 1, to: date) ?? date
          Divider()
          DatePicker(
            selection: Binding(get: { max(checkout ?? next, next) }, set: { checkout = $0 }),
            in: next..., displayedComponents: .date
          ) {
            Label {
              Text("Check-out")
            } icon: {
              ActionLine("calendar")
            }
          }
        }
        if mode != .expense && mode != .idea && !asIdea {
          Divider()
          HStack {
            Label {
              Text("Status")
            } icon: {
              ActionLine("flag")
            }
            Spacer()
            Picker("Status", selection: $status) {
              ForEach(["Planned", "Booked", "Maybe"], id: \.self) { Text(Wording.status($0)).tag($0) }
            }.labelsHidden()
          }
        }
      }.font(.custom("Tupa-Strong", size: 16)).padding(16).glassEffect(
        .regular, in: .rect(cornerRadius: 22))
      if mode != .expense && trip.travelers.count > 1 {
        VStack(alignment: .leading, spacing: 10) {
          Label {
            Text("Who’s going")
          } icon: {
            ActionLine("people")
          }.font(.custom("Tupa-Strong", size: 16))
          ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
              chip(String(localized: "Everyone"), selected: who.isEmpty) { who = [] }
              ForEach(trip.travelers) { person in
                chip(person.name, selected: who.contains(person.id), person: person) {
                  if who.contains(person.id) { who.remove(person.id) } else { who.insert(person.id) }
                  if who.count == trip.travelers.count { who = [] }
                }
              }
            }
          }
        }.padding(16).glassEffect(.regular, in: .rect(cornerRadius: 22))
      }
      if mode != .expense && mode != .idea && !asIdea {
        HStack {
          CurrencyButton(
            code: Binding(get: { priceCurrency ?? trip.currency }, set: { priceCurrency = $0 }))
          TextField("Price", text: $price).keyboardType(.decimalPad)
        }.tupaField()
      }
      if mode != .expense {
        TextField("Notes", text: $notes, axis: .vertical).lineLimit(2...5).tupaField()
      }
      if let initial, trip.items.contains(where: { $0.id == initial.id }) {
        Button {
          trip.items.removeAll { $0.id == initial.id }
          var idea = initial
          idea.status = "Maybe"
          trip.ideas.append(idea)
          dismiss()
        } label: {
          HStack(spacing: 9) {
            Glyph("idea", 20)
            Text("Move to ideas").font(.custom("Tupa-Strong", size: 16))
          }.frame(maxWidth: .infinity, minHeight: 36)
        }.buttonStyle(.glass)
      }
    }
  }

  private func chip(
    _ label: String, selected: Bool, person: Traveler? = nil, action: @escaping () -> Void
  ) -> some View {
    Button(action: action) {
      HStack(spacing: 6) {
        if let person {
          PersonAvatar(name: person.name, emoji: person.emoji, photo: person.photo, size: 22)
        }
        Text(label).font(.custom("Tupa-Strong", size: 14))
      }.padding(.horizontal, 12).frame(minHeight: 36)
        .background(.primary.opacity(selected ? 0.14 : 0.05), in: .capsule)
        .overlay { Capsule().stroke(.primary.opacity(selected ? 0.35 : 0), lineWidth: 1) }
    }.buttonStyle(.plain).accessibilityAddTraits(selected ? .isSelected : [])
  }

  private func suggestDate(for item: CaptureMode) {
    guard initial == nil else { return }
    defer { date = ActivityIntent(text).resolvedDate(defaultDate: date, trip: trip, now: now) }
    if item == .expense {
      date = now
      return
    }
    let day = selectedDay ?? (trip.isActive(now) || trip.undated == true ? now : trip.start)
    let hour = item == .food ? 19 : item == .lodging ? 15 : 10
    date = trip.calendar.date(bySettingHour: hour, minute: 0, second: 0, of: day) ?? day
  }

  private func apply(_ place: PlaceSuggestion) {
    lookingForPlace = false
    withAnimation(reduceMotion ? nil : .smooth) {
      if title.isEmpty || ActivityIntent(title).generic { title = place.title }
      selectedPlace = place
      location = place.label
    }
  }
  private func review(_ place: PlaceSuggestion?) {
    dictation.cancel()
    withAnimation(reduceMotion ? nil : .snappy) {
      mode = asIdea ? .idea : .activity
      if !asIdea { inferMode() }
      suggestDate(for: mode)
      title = text
      location = ""
      selectedPlace = nil
      if let place { apply(place) }
      showEditor = true
    }
  }
  private func choose(_ item: CaptureMode) {
    dictation.cancel()
    withAnimation(reduceMotion ? nil : .snappy) {
      mode = item
      title = text
      showEditor = true
      suggestDate(for: item)
    }
  }
  private func inferMode() {
    let value = text.lowercased()
    if value.contains("ua ") || value.contains("flight") || value.contains("plane")
      || value.contains("航班") || value.contains("飞机")
    {
      mode = .flight
    } else if value.contains("hotel") || value.contains("stay") || value.contains("酒店")
      || value.contains("住宿")
    {
      mode = .lodging
    } else if value.contains("dinner") || value.contains("restaurant") || value.contains("lunch")
      || value.contains("餐厅") || value.contains("晚餐") || value.contains("午餐")
    {
      mode = .food
    } else if value.contains("paid") || value.contains("$") || value.contains("expense")
      || value.contains("花了") || value.contains("付款")
    {
      mode = .expense
    }
  }
  private func save() {
    let name = title.trimmingCharacters(in: .whitespacesAndNewlines)
    if mode == .expense {
      guard let value = Decimal(string: amount.replacingOccurrences(of: ",", with: ".")), value > 0
      else {
        error = String(localized: "Enter an amount greater than zero.")
        return
      }
      guard let payer = trip.travelers.first?.id else {
        error = String(localized: "Add a traveler first.")
        return
      }
      trip.expenses.append(
        Expense(
          title: name.isEmpty ? String(localized: "Expense") : name, amount: value, payer: payer,
          participants: trip.travelers.map(\.id), date: date, currency: currency ?? trip.currency,
          settlement: false))
    } else {
      guard !name.isEmpty else {
        error = String(localized: "Add a name before saving.")
        return
      }
      let kind = initial?.kind ?? mode.rawValue
      var stop = initial ?? Stop(title: name, date: date)
      stop.title = name
      stop.date = date
      stop.kind = kind
      if stop.location != location {
        stop.latitude = nil
        stop.longitude = nil
      }
      if let place = selectedPlace, place.label == location {
        stop.latitude = place.latitude
        stop.longitude = place.longitude
      }
      stop.location = location
      stop.notes = notes
      stop.who = who.isEmpty ? nil : trip.travelers.map(\.id).filter { who.contains($0) }
      if mode == .flight {
        let number = flightNumber.trimmingCharacters(in: .whitespaces).uppercased()
        stop.number = number.isEmpty ? nil : number
      }
      let cleanPrice = price.replacingOccurrences(of: ",", with: ".").trimmingCharacters(in: .whitespaces)
      stop.price = Decimal(string: cleanPrice).flatMap { $0 > 0 ? $0 : nil }
      stop.priceCurrency = stop.price == nil ? nil : (priceCurrency ?? trip.currency)
      stop.status = mode == .idea || asIdea ? "Maybe" : status
      stop.end =
        mode == .lodging
        ? max(checkout ?? date, trip.calendar.date(byAdding: .day, value: 1, to: date) ?? date)
        : initial?.end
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
      flightLookupMessage = String(localized: "Enter an airline code and flight number.")
      return
    }
    lookingUpFlight = true
    defer { lookingUpFlight = false }
    var components = URLComponents(string: "https://tupa.one/api/flights/lookup")
    components?.queryItems = [
      URLQueryItem(name: "number", value: compact),
      URLQueryItem(name: "date", value: dayString(date)),
    ]
    guard let url = components?.url else {
      flightLookupMessage = String(localized: "Flight lookup is unavailable.")
      return
    }
    do {
      let (data, _) = try await URLSession.shared.data(from: url)
      let answer = try JSONDecoder().decode(PrivateFlightResponse.self, from: data)
      guard let leg = answer.flights.first else {
        flightLookupMessage = String(localized: "No matching flight was found. You can still add it manually.")
        return
      }
      flightNumber = "\(leg.carrier) \(leg.number)"
      location = "\(leg.from.city ?? leg.from.name) → \(leg.to.city ?? leg.to.name)"
      title = String(localized: "Flight \(flightNumber): \(leg.from.code) to \(leg.to.code)")
      flightLookupMessage = String(localized: "Route found: \(location)")
    } catch {
      flightLookupMessage = String(localized: "Flight lookup is unavailable. You can add the flight manually.")
    }
  }
  private func dayString(_ date: Date) -> String {
    let formatter = DateFormatter()
    formatter.calendar = Calendar(identifier: .gregorian)
    formatter.timeZone = trip.calendar.timeZone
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
