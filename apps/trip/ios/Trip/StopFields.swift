import SwiftUI
import TripCore
import TupaAppUI
import TupaTokens
import TupaUI
import TupaWorld

/// The fields of a plan or an idea below its name and kind. An idea is a plan whose day is still
/// open.
struct StopFields: View {
  let plan: TripPlan
  /// The plan as it was saved.
  let known: Stop?
  @Binding var form: Layers<StopValues>
  /// A place or a flight names a plan that has no name yet.
  @Binding var title: String
  @Environment(\.dynamicTypeSize) private var typeSize
  @State private var search: PlaceSearch
  @State private var opened = false
  @FocusState private var typingPlace: Bool

  init(plan: TripPlan, known: Stop?, form: Binding<Layers<StopValues>>, title: Binding<String>) {
    (self.plan, self.known) = (plan, known)
    (_form, _title) = (form, title)
    let near = plan.destinations.first
    _search = State(
      initialValue: PlaceSearch(.spot(latitude: near?.latitude, longitude: near?.longitude)))
  }

  private var kind: StopKind { form[\.kind] }
  private var journey: Bool { kind == .flight || kind == .train }
  /// Something in the last part is filled in.
  private var filled: Bool {
    let (values, details) = (form.values, form.values.details)
    return [
      details.confirmation, details.link, details.carrier, details.provider, details.room,
      values.price,
    ].contains { !($0 ?? "").isEmpty } || details.status != nil
      || values.going.count < plan.people.count
  }

  var body: some View {
    let day = form[\.day]
    let days = Set(plan.days.map(\.day) + [day].compactMap(\.self)).sorted()
    Group {
      if journey {
        Section {
          field("form.number", \.details.number, example: "form.numberExample")
            .textInputAutocapitalization(.characters)
            .modifier(Took(on: form.isRead(\.details.number)))
          field("form.seat", \.details.seat).textInputAutocapitalization(.characters)
          if kind == .flight, let day, let number = form[\.details.number], !number.isEmpty {
            FlightLookup(number: number, day: day, pick: fly)
          }
        }
        .onChange(of: form[\.details.number]) { form[\.flown] = nil }
      }
      if !days.isEmpty {
        Section {
          Picker(t("form.when"), selection: $form[\.day]) {
            Text(t("form.someday")).tag(Day?.none)
            // A sentence may name a day around the trip.
            ForEach(days, id: \.self) { Text(label($0)).tag(Day?.some($0)) }
          }
          .modifier(Took(on: form.isRead(\.day)))
          if let day, kind == .stay {
            Picker(
              t("form.leave"),
              selection: Binding(get: { nights(day) }, set: { form[\.nights] = $0 })
            ) {
              ForEach(nightChoices(day), id: \.self) { Text(label(day.adding($0))).tag($0) }
            }
            .modifier(Took(on: form.isRead(\.nights)))
            if form.values.details.status != .maybe,
              let taken = plan.otherStay(from: day, nights: nights(day), own: known?.id)
            {
              Text(t("form.sameNights", ["title": taken.title]))
                .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
            }
          }
          if day != nil || form[\.time] != nil {
            OptionalDateRow(
              t("form.time"),
              date: Binding(
                get: { form[\.time] },
                set: { next in
                  // Dinner an hour later also ends an hour later.
                  let end = form.values.movedEnd(to: next)
                  form[\.time] = next
                  form[\.endTime] = end
                }), components: .hourAndMinute,
              empty: t("trip.anytime"), clear: t("trip.anytime"),
              suggestion: StopValues.clock(kind == .stay ? "15:00" : "10:00")!
            )
            .modifier(Took(on: form.isRead(\.time)))
            if let time = form[\.time] {
              OptionalDateRow(
                t("form.endTime"), date: $form[\.endTime], components: .hourAndMinute,
                empty: t("common.optional"), clear: t("common.optional"),
                suggestion: kind == .stay
                  ? StopValues.clock("11:00")! : time.addingTimeInterval(3600)
              )
              .modifier(Took(on: form.isRead(\.endTime)))
            }
          }
        }
      }
      Section {
        TextField(t("form.place"), text: $form[\.place], prompt: hint("form.place"))
          .focused($typingPlace).submitLabel(.done)
          .onChange(of: form[\.place]) {
            guard typingPlace else { return }
            // Typing another place forgets where the last one was.
            forgetSpot()
            search.look(for: form[\.place])
          }
          .modifier(Took(on: form.isRead(\.place)))
        PlaceRows(search, choose: pick)
        if let address = form[\.details.address] {
          Text(address).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
        }
        TextField(
          t("form.notes"), text: $form[\.notes], prompt: hint("form.notes"), axis: .vertical
        )
        .lineLimit(2...8)
        // With several lines, words in the field take the place of its name.
        .accessibilityLabel(t("form.notes"))
      }
      // Without a day it only shows what is known, so that nothing is kept without a word.
      if filled || (day != nil && opened) {
        booking
      } else if day != nil {
        Button(t("form.details")) { withAnimation(TupaTokens.Motion.morph) { opened = true } }
      }
    }
    .animation(TupaTokens.Motion.morph, value: day == nil)
    .animation(TupaTokens.Motion.morph, value: kind)
    // Once open it stays open, also when the last field is emptied.
    .onChange(of: filled, initial: true) { if filled { opened = true } }
    // The places that a sentence may have meant.
    .onChange(of: form.isRead(\.place) ? form[\.place] : "", initial: true) { _, place in
      if !typingPlace, !place.isEmpty { search.look(for: place) }
    }
  }

  private func name(_ name: String) {
    if title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { title = name }
  }
  private func forgetSpot() {
    form[\.details.address] = nil
    form[\.details.latitude] = nil
    form[\.details.longitude] = nil
  }

  private func fly(_ flight: WorldFlight) {
    let (from, to) = (flight.from, flight.to)
    name([from, to].map { $0.city ?? $0.airport }.joined(separator: " → "))
    (form[\.time], form[\.endTime]) = (StopValues.clock(from.time), StopValues.clock(to.time))
    if let airline = flight.airline { form[\.details.carrier] = airline }
    typingPlace = false
    form[\.place] = from.airport
    form[\.details.address] = from.terminal.map { t("form.terminal", ["name": $0]) }
    (form[\.details.latitude], form[\.details.longitude]) = (from.latitude, from.longitude)
    form[\.flown] = flight
  }

  private func field(
    _ label: String, _ key: WritableKeyPath<StopValues, String?>, example: String? = nil
  ) -> some View {
    LabeledContent {
      TextField(
        t(label),
        text: Binding(get: { form[key] ?? "" }, set: { form[key] = $0 }),
        prompt: hint(example ?? "common.optional")
      )
      .accessibilityLabel(t(label))
      .multilineTextAlignment(.trailing).autocorrectionDisabled()
    } label: {
      // A row gives its label half the width at most, which cuts a long one.
      Text(t(label)).fixedSize(horizontal: !typeSize.isAccessibilitySize, vertical: false)
    }
  }

  @ViewBuilder private var booking: some View {
    Section {
      Picker(
        t("form.status"),
        selection: Binding(
          get: { form[\.details.status] ?? .planned },
          set: { form[\.details.status] = $0 == .planned ? nil : $0 })
      ) {
        ForEach(StopStatus.allCases, id: \.self) { Text(t("status.\($0.rawValue)")).tag($0) }
      }
      LabeledContent {
        HStack(spacing: 4) {
          TextField(t("form.price"), text: $form[\.price], prompt: hint("common.optional"))
            .accessibilityLabel(t("form.price"))
            .keyboardType(.decimalPad).multilineTextAlignment(.trailing).monospacedDigit()
            .cursorAtTheEnd()
          CurrencyMenu(selection: $form[\.currency], likely: [plan.details.currency])
        }
      } label: {
        // The field says its own name.
        Text(t("form.price")).accessibilityHidden(true)
      }
      if journey { field("form.carrier", \.details.carrier, example: "form.carrierExample") }
      if kind == .stay { field("form.room", \.details.room) }
      field("form.provider", \.details.provider, example: "form.providerExample")
      field("form.confirmation", \.details.confirmation).textInputAutocapitalization(.characters)
      field("form.link", \.details.link).keyboardType(.URL).textInputAutocapitalization(.never)
    }
    if plan.people.count > 1 {
      Section {
        ForEach(plan.people) { person in
          let on = form[\.going].contains(person.id)
          Button {
            if on { form[\.going].remove(person.id) } else { form[\.going].insert(person.id) }
          } label: {
            HStack {
              Text(person.name)
              Spacer()
              if on { TupaIconView(.check).frame(width: 20) }
            }
          }
          .buttonStyle(RowButton())
          .accessibilityAddTraits(on ? .isSelected : [])
        }
      } header: {
        FormCaption(t("form.who"))
      }
    }
  }

  private func pick(_ item: PlaceSearch.Item) {
    typingPlace = false
    forgetSpot()
    form[\.place] = item.title
    name(item.title)
    form[\.details.address] = item.detail.isEmpty ? nil : item.detail
    search.look(for: "")
    Task {
      guard let found = await search.find(item), form[\.place] == item.title else { return }
      (form[\.details.latitude], form[\.details.longitude]) = (found.latitude, found.longitude)
    }
  }

  private func label(_ day: Day) -> String { formats.day(day) + "   " + formats.weekday(day) }
  private func nights(_ day: Day) -> Int { form[\.nights] ?? plan.usualNights(from: day) }
  private func nightChoices(_ day: Day) -> [Int] {
    let left = plan.days.last.map { day.days(until: $0.day) } ?? 0
    return Array(Set([nights(day)] + (left > 0 ? Array(1...left) : []))).sorted()
  }
}

/// What can be added, each with its picture. Once one is chosen, only that one is lit.
struct KindGrid: View {
  let kinds: [AddKind]
  let columns: Int
  let chosen: AddKind?
  let choose: (AddKind) -> Void

  var body: some View {
    LazyVGrid(
      columns: Array(repeating: GridItem(spacing: 8), count: columns), spacing: 8
    ) {
      ForEach(kinds, id: \.self) { one in
        let on = chosen == one
        Button {
          choose(one)
        } label: {
          // Four in a row leave no room for a word beside its picture.
          let line = columns > 3
            ? AnyLayout(VStackLayout(spacing: 4)) : AnyLayout(HStackLayout(spacing: 6))
          line {
            TupaIconView(one.icon, lit: on || chosen == nil).frame(width: columns > 3 ? 26 : 20)
            Text(one.name)
          }
          .font(tupaFont(columns > 3 ? 13 : 15, .semibold, relativeTo: .subheadline))
          .lineLimit(1).minimumScaleFactor(0.7)
          .padding(.horizontal, columns > 3 ? 4 : 8)
          .frame(maxWidth: .infinity, minHeight: columns > 3 ? 66 : TupaTokens.Size.touch)
          .foregroundStyle(on ? .onInk : .ink)
          .background(
            on ? AnyShapeStyle(.ink) : AnyShapeStyle(.formField),
            in: .rect(cornerRadius: 22, style: .continuous))
          // A word that changes before its ground cannot be read, so they change at once.
          .transaction(value: on) { $0.animation = nil }
          .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
      }
    }
    .animation(TupaTokens.Motion.lift, value: chosen)
    .sensoryFeedback(.selection, trigger: chosen)
  }
}

extension AddKind {
  var icon: TupaIcon {
    switch self {
    case .stop(let kind): kind.icon
    case .expense: .receipt
    case .task: .list
    }
  }
  @MainActor var name: String {
    switch self {
    case .stop(let kind): t("kind.\(kind.rawValue)")
    case .expense: t("nav.expense")
    case .task: t("nav.task")
    }
  }
}

/// A row lights up for a moment when a sentence fills it in.
struct Took: ViewModifier {
  let on: Bool
  @State private var lit = false
  func body(content: Content) -> some View {
    content
      .listRowBackground(
        ZStack {
          Rectangle().fill(.formField)
          Rectangle().fill(.ink.opacity(lit ? 0.18 : 0))
        }
      )
      .onChange(of: on, initial: true) {
        guard on else { return }
        lit = true
        withAnimation(.easeOut(duration: 1.1).delay(0.1)) { lit = false }
      }
  }
}

struct FormMistake: Error { let text: String }

extension StopValues {
  @MainActor init(_ plan: TripPlan, day: Day?, time: String? = nil, stop: Stop? = nil, idea: Idea? = nil) {
    let waiting = idea?.planned
    let price = (stop?.details ?? waiting?.details)?.price
    self.init(currency: price?.currency ?? plan.details.currency ?? preferences.homeCurrency)
    kind = stop?.kind ?? idea?.kind ?? .activity
    self.day = stop?.day ?? day
    self.time = (stop.map { $0.anytime ? nil : $0.start.clock(in: $0.timeZone) } ?? waiting?.time ?? time)
      .flatMap(Self.clock)
    endTime =
      stop.map { stop in stop.end.flatMap { Self.clock($0.clock(in: stop.endTimeZone)) } }
      ?? waiting?.endTime.flatMap(Self.clock)
    nights = stop.map { stop in max(1, stop.endDay.map { stop.day.days(until: $0) } ?? 1) }
    place = stop?.place ?? waiting?.place ?? ""
    notes = stop?.notes ?? (waiting == nil ? idea?.notes : waiting?.notes) ?? ""
    details = stop?.details ?? waiting?.details ?? StopDetails()
    going = Set(details.people ?? plan.people.map(\.id))
    self.price = price.map { amountText($0.minor, $0.currency) } ?? ""
  }

  /// What to save, or what is wrong.
  @MainActor func input(
    title: String, in plan: TripPlan, before stop: Stop? = nil
  ) -> Result<StopInput, FormMistake> {
    var details = details
    details.link = Self.webAddress(details.link)
    if let link = details.link, URL(string: link)?.host()?.isEmpty ?? true {
      return .failure(FormMistake(text: t("error.link")))
    }
    let priced = !price.trimmingCharacters(in: .whitespaces).isEmpty
    let minor = parseAmount(price, currency)
    if priced, minor == nil {
      return .failure(FormMistake(text: t("error.amount", ["example": "1280"])))
    }
    details.price = minor.map { Price(minor: $0, currency: currency) }
    if kind != .flight, kind != .train {
      (details.number, details.seat, details.carrier) = (nil, nil, nil)
    }
    if kind != .stay { details.room = nil }
    let some = !going.isEmpty && going.count < plan.people.count
    details.people = some ? plan.people.map(\.id).filter(going.contains) : nil
    // A plan that lasts longer than a day keeps its length. A shorter one ends on the next time the
    // clock shows its end, which `saveStop` works out.
    let stay = kind == .stay
    let known = stop.flatMap { stop in stop.endDay.map { stop.day.days(until: $0) } } ?? 0
    // A flight may land on the day before, on the other side of the Pacific.
    let flown = kind == .flight ? self.flown : nil
    let over =
      flown.map { $0.from.day.days(until: $0.to.day) }
      ?? (stay ? nights ?? day.map(plan.usualNights(from:)) : known > 1 || known < 0 ? known : nil)
    var input = StopInput(
      title: title, kind: kind, day: day,
      time: time?.clock(in: .gmt) ?? (stay && day != nil ? "15:00" : nil),
      endTime: endTime?.clock(in: .gmt) ?? (stay && day != nil ? "11:00" : nil),
      endDay: over.flatMap { day?.adding($0) }, place: place, notes: notes, details: details)
    input.timeZone = flown.flatMap { TimeZone(identifier: $0.from.timeZone) }
    input.endTimeZone = flown.flatMap { TimeZone(identifier: $0.to.timeZone) }
    return .success(input)
  }

  /// People leave out the first part of an address.
  private static func webAddress(_ text: String?) -> String? {
    let text = (text ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    if text.isEmpty { return nil }
    return text.lowercased().hasPrefix("http://") || text.lowercased().hasPrefix("https://")
      ? text : "https://" + text
  }
}
