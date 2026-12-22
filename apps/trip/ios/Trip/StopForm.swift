import SwiftUI
import TripCore
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI
import TupaWorld

/// One form for plans and ideas. An idea is a plan whose day is still open.
struct StopForm: View {
  let plan: TripPlan
  let suggested: Day?
  let stop: Stop?
  let idea: Idea?
  /// It is filled from a sentence, so nothing asks for the keyboard.
  private let isRead: Bool
  @Environment(RecordStore.self) private var store
  @Environment(Toasts.self) private var toasts
  @Environment(Router.self) private var router
  @Environment(\.dynamicTypeSize) private var typeSize
  @State private var title: String
  @State private var kind: StopKind
  @State private var day: Day?
  @State private var time: Date?
  @State private var endTime: Date?
  @State private var nights: Int
  @State private var place: String
  @State private var notes: String
  @State private var details: StopDetails
  @State private var search: PlaceSearch
  @State private var going: Set<String>
  @State private var price: String
  @State private var currency: String
  @State private var more: Bool
  /// What the airports say about themselves. It is kept until the flight is another one.
  @State private var flown: WorldFlight?
  @FocusState private var typingPlace: Bool
  @FocusState private var typing: Bool

  init(
    plan: TripPlan, day: Day?, stop: Stop?, idea: Idea?, time: String? = nil,
    draft: StopDraft? = nil
  ) {
    isRead = draft != nil
    self.plan = plan
    self.stop = stop
    self.idea = idea
    suggested = day
    _title = State(initialValue: stop?.title ?? idea?.name ?? draft?.title ?? "")
    _kind = State(initialValue: stop?.kind ?? idea?.kind ?? draft?.kind ?? .activity)
    _day = State(initialValue: stop?.day ?? day)
    _time = State(
      initialValue: stop.map { $0.anytime ? nil : Self.date($0.start.clock(in: $0.timeZone)) }
        ?? (draft?.time ?? time).flatMap(Self.date))
    _endTime = State(
      initialValue: stop.flatMap { stop in
        stop.end.flatMap { Self.date($0.clock(in: stop.endTimeZone)) }
      } ?? draft?.endTime.flatMap(Self.date))
    _nights = State(
      initialValue: max(
        1,
        stop.flatMap { stop in stop.endDay.map { stop.day.days(until: $0) } }
          ?? draft?.nights ?? 1))
    _place = State(initialValue: stop?.place ?? draft?.place ?? "")
    _notes = State(initialValue: stop?.notes ?? idea?.notes ?? "")
    var known = stop?.details ?? StopDetails()
    if let draft {
      (known.number, known.price) = (draft.number, draft.price)
      (known.people, known.status) = (draft.people, draft.status)
    }
    _details = State(initialValue: known)
    _going = State(initialValue: Set(known.people ?? plan.people.map(\.id)))
    _more = State(
      initialValue: known.confirmation != nil || known.link != nil || known.people != nil
        || known.status != nil || known.price != nil || known.carrier != nil
        || known.provider != nil || known.room != nil)
    _price = State(initialValue: known.price.map { amountText($0.minor, $0.currency) } ?? "")
    _currency = State(
      initialValue: known.price?.currency ?? plan.details.currency ?? preferences.homeCurrency)
    let near = plan.destinations.first
    _search = State(
      initialValue: PlaceSearch(.spot(latitude: near?.latitude, longitude: near?.longitude)))
  }

  /// A clock as a date in UTC, for the time picker.
  private static func date(_ clock: String) -> Date? {
    Date(day: "2000-01-01", clock: clock, in: .gmt)
  }

  private var heading: String {
    let exists = stop != nil || idea != nil
    if exists { return t(stop != nil || suggested != nil ? "form.editStop" : "form.editIdea") }
    return t(suggested != nil ? "form.newStop" : "form.newIdea")
  }

  var body: some View {
    FormSheet(
      heading, labels: formLabels,
      ready: !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
      keyboard: stop == nil && idea == nil && !isRead ? .default : nil, save: save,
      delete: (stop?.id ?? idea?.id).map { id in { remove(id) } }
    ) {
      Section {
        TextField(t("form.what"), text: $title, prompt: hint("example.\(kind.rawValue)"))
          .accessibilityLabel(t("form.what"))
          .focused($typing).submitLabel(.done)
      } header: {
        Text(t("form.what"))
      }
      Section { kinds }.listRowInsets(.init()).listRowBackground(Color.clear)
      if journey {
        Section {
          field("form.number", \.number, example: "form.numberExample")
            .textInputAutocapitalization(.characters)
          field("form.seat", \.seat).textInputAutocapitalization(.characters)
          if kind == .flight, let day, !(details.number ?? "").isEmpty {
            FlightLookup(number: details.number ?? "", day: day, pick: fly)
          }
        }
        .onChange(of: details.number) { flown = nil }
      }
      if !plan.days.isEmpty {
        Section {
          Picker(t("form.when"), selection: $day) {
            Text(t("form.someday")).tag(Day?.none)
            ForEach(plan.days) { Text(label($0.day)).tag(Day?.some($0.day)) }
          }
          if let day, kind == .stay {
            Picker(t("form.leave"), selection: $nights) {
              ForEach(nightChoices(day), id: \.self) { Text(label(day.adding($0))).tag($0) }
            }
          }
          if day != nil {
            OptionalDateRow(
              t("form.time"), date: $time, components: .hourAndMinute, empty: t("trip.anytime"),
              clear: t("trip.anytime"), suggestion: Self.date(kind == .stay ? "15:00" : "10:00")!)
            if time != nil {
              OptionalDateRow(
                t("form.endTime"), date: $endTime, components: .hourAndMinute,
                empty: t("common.optional"), clear: t("common.optional"),
                suggestion: kind == .stay ? Self.date("11:00")! : time!.addingTimeInterval(3600))
            }
          }
        }
      }
      Section {
        TextField(t("form.place"), text: $place, prompt: hint("form.place"))
          .focused($typingPlace).submitLabel(.done)
          .onChange(of: place) {
            guard typingPlace else { return }
            // Typing another place forgets where the last one was.
            (details.address, details.latitude, details.longitude) = (nil, nil, nil)
            search.look(for: place)
          }
        PlaceRows(search, choose: pick)
        if let address = details.address {
          Text(address).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
        }
        TextField(t("form.notes"), text: $notes, prompt: hint("form.notes"), axis: .vertical)
          .lineLimit(2...8)
      }
      if day != nil {
        if more {
          booking
        } else {
          Button(t("form.details")) { withAnimation(TupaTokens.Motion.morph) { more = true } }
        }
      }
    }
    .onAppear { if stop == nil, idea == nil, !isRead { typing = true } }
    .animation(TupaTokens.Motion.morph, value: day == nil)
    .animation(TupaTokens.Motion.morph, value: kind)
  }

  private func fly(_ flight: WorldFlight) {
    let (from, to) = (flight.from, flight.to)
    if title.trimmingCharacters(in: .whitespaces).isEmpty {
      title = [from, to].map { $0.city ?? $0.airport }.joined(separator: " → ")
    }
    (time, endTime) = (Self.date(from.time), Self.date(to.time))
    if let airline = flight.airline { details.carrier = airline }
    typingPlace = false
    place = from.airport
    details.address = from.terminal.map { t("form.terminal", ["name": $0]) }
    (details.latitude, details.longitude) = (from.latitude, from.longitude)
    flown = flight
  }

  private var journey: Bool { kind == .flight || kind == .train }

  private func field(
    _ label: String, _ key: WritableKeyPath<StopDetails, String?>, example: String? = nil
  ) -> some View {
    LabeledContent {
      TextField(
        t(label),
        text: Binding(get: { details[keyPath: key] ?? "" }, set: { details[keyPath: key] = $0 }),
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
          get: { details.status ?? .planned }, set: { details.status = $0 == .planned ? nil : $0 })
      ) {
        ForEach(StopStatus.allCases, id: \.self) { Text(t("status.\($0.rawValue)")).tag($0) }
      }
      LabeledContent(t("form.price")) {
        HStack(spacing: 4) {
          TextField(t("form.price"), text: $price, prompt: hint("common.optional"))
            .accessibilityLabel(t("form.price"))
            .keyboardType(.decimalPad).multilineTextAlignment(.trailing).monospacedDigit()
          CurrencyMenu(selection: $currency, likely: [plan.details.currency])
        }
      }
      if journey { field("form.carrier", \.carrier, example: "form.carrierExample") }
      if kind == .stay { field("form.room", \.room) }
      field("form.provider", \.provider, example: "form.providerExample")
      field("form.confirmation", \.confirmation).textInputAutocapitalization(.characters)
      field("form.link", \.link).keyboardType(.URL).textInputAutocapitalization(.never)
    }
    if plan.people.count > 1 {
      Section(t("form.who")) {
        ForEach(plan.people) { person in
          let on = going.contains(person.id)
          Button {
            if on { going.remove(person.id) } else { going.insert(person.id) }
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
      }
    }
  }

  private func pick(_ item: PlaceSearch.Item) {
    typingPlace = false
    place = item.title
    if title.trimmingCharacters(in: .whitespaces).isEmpty { title = item.title }
    details.address = item.detail.isEmpty ? nil : item.detail
    search.look(for: "")
    Task {
      guard let found = await search.find(item), place == item.title else { return }
      (details.latitude, details.longitude) = (found.latitude, found.longitude)
    }
  }

  /// People leave out the first part of an address.
  private static func webAddress(_ text: String?) -> String? {
    let text = (text ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    if text.isEmpty { return nil }
    return text.lowercased().hasPrefix("http://") || text.lowercased().hasPrefix("https://")
      ? text : "https://" + text
  }

  private var kinds: some View {
    LazyVGrid(columns: Array(repeating: GridItem(spacing: 8), count: 3), spacing: 8) {
      ForEach(StopKind.allCases, id: \.self) { one in
        let on = kind == one
        Button {
          kind = one
        } label: {
          HStack(spacing: 6) {
            TupaIconView(one.icon).frame(width: 20)
            Text(t("kind.\(one.rawValue)"))
          }
          .font(tupaFont(15, .semibold, relativeTo: .subheadline))
          .lineLimit(1).minimumScaleFactor(0.7)
          .padding(.horizontal, 8)
          .frame(maxWidth: .infinity, minHeight: TupaTokens.Size.touch)
          .foregroundStyle(on ? .onInk : .ink)
          .background(on ? AnyShapeStyle(.ink) : AnyShapeStyle(.formField), in: .capsule)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
      }
    }
    .sensoryFeedback(.selection, trigger: kind)
  }

  private func label(_ day: Day) -> String { formats.day(day) + "   " + formats.weekday(day) }
  private func nightChoices(_ day: Day) -> [Int] {
    let left = plan.days.last.map { day.days(until: $0.day) } ?? 0
    return Array(Set([nights] + (left > 0 ? Array(1...left) : []))).sorted()
  }

  private func save() throws -> String? {
    if title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return t("error.what") }
    var details = details
    details.link = Self.webAddress(details.link)
    if let link = details.link, URL(string: link)?.host()?.isEmpty ?? true {
      return t("error.link")
    }
    let priced = !price.trimmingCharacters(in: .whitespaces).isEmpty
    let minor = parseAmount(price, currency)
    if priced, minor == nil { return t("error.amount", ["example": "1280"]) }
    details.price = minor.map { Price(minor: $0, currency: currency) }
    if !journey { (details.number, details.seat, details.carrier) = (nil, nil, nil) }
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
      ?? (stay ? nights : known > 1 || known < 0 ? known : nil)
    var input = StopInput(
      title: title, kind: kind, day: day,
      time: time?.clock(in: .gmt) ?? (stay && day != nil ? "15:00" : nil),
      endTime: endTime?.clock(in: .gmt) ?? (stay && day != nil ? "11:00" : nil),
      endDay: over.flatMap { day?.adding($0) }, place: place, notes: notes,
      details: details)
    input.timeZone = flown.flatMap { TimeZone(identifier: $0.from.timeZone) }
    input.endTimeZone = flown.flatMap { TimeZone(identifier: $0.to.timeZone) }
    let added = try store.saveStop(
      input, in: plan.trip, stop: stop, idea: idea)
    router.show(added, of: plan)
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
