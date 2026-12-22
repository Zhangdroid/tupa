import SwiftUI
import TripCore
import TupaAppUI
import TupaRecords
import TupaScenes
import TupaTokens
import TupaUI
import TupaWorld

@MainActor let formLabels = FormLabels(
  cancel: t("common.cancel"), save: t("common.save"), delete: t("common.delete"),
  failed: t("common.saveFailed"))

/// A new trip needs only a place. The place suggests the name, the local time, the money and the
/// photo, and the page behind the sheet changes with it.
struct TripForm: View {
  let plan: TripPlan?
  @Environment(RecordStore.self) private var store
  @Environment(Session.self) private var session
  @Environment(Router.self) private var router
  @Environment(SceneHost.self) private var scenes
  @Environment(Toasts.self) private var toasts
  @State private var places: [TripDestination]
  @State private var query = ""
  @State private var search = PlaceSearch(.destination)
  @State private var title: String
  @State private var start: Date?
  @State private var end: Date?
  @State private var showsCalendar = false
  @State private var names: [String] = []
  @State private var name = ""
  @State private var budget: String
  @State private var offered: [WorldPhoto] = []
  // Nil follows the first place.
  @State private var chosenPhoto: WorldPhoto??
  @State private var chosenScene: SceneChoice?
  @State private var chosenZone: String?
  @State private var chosenCurrency: String?
  @State private var more = false
  @FocusState private var typingPlace: Bool
  @State private var detent: PresentationDetent

  // Above the keyboard only the place shows, so the picture stays in view while it changes.
  private static let small = PresentationDetent.height(172)
  private static let suggesting = PresentationDetent.fraction(0.8)
  private static let medium = PresentationDetent.fraction(0.64)

  init(plan: TripPlan?) {
    self.plan = plan
    _detent = State(initialValue: plan == nil ? Self.small : .large)
    let known = plan?.details
    _places = State(initialValue: plan?.destinations ?? [])
    // A name that nobody typed keeps following the places and the dates.
    let automatic = plan.map {
      defaultTitle($0.destinations, startDay: $0.details.startDay, in: $0.timeZone)
    }
    _title = State(initialValue: plan.map { $0.title == automatic ? "" : $0.title } ?? "")
    _start = State(initialValue: known?.startDay?.date)
    _end = State(initialValue: (known?.endDay ?? known?.startDay)?.date)
    _chosenPhoto = State(initialValue: plan.map { .some($0.photo) })
    _chosenScene = State(initialValue: plan?.scene)
    let amount = known?.budgetMinor.flatMap { minor in
      known?.currency.map { amountText(minor, $0) }
    }
    _budget = State(initialValue: amount ?? "")
  }

  private var typed: String { query.trimmingCharacters(in: .whitespacesAndNewlines) }
  /// Text that is still in the field counts, because people expect the main button to include it.
  private var all: [TripDestination] { places + (typed.isEmpty ? [] : [.init(name: typed)]) }
  private var first: TripDestination? { all.first }
  private var guess: PlaceGuess? { first.flatMap { PlaceGuess($0.name) } }
  private var scene: SceneChoice { chosenScene ?? guess?.scene ?? .arch }
  /// Another first place brings its own time and money.
  private var kept: TripDetails? {
    first?.name == plan?.destinations.first?.name ? plan?.details : nil
  }
  private var zone: String {
    chosenZone ?? kept?.timeZone ?? first?.timeZone ?? guess?.timeZone ?? plan?.details.timeZone
      ?? TimeZone.current.identifier
  }
  private var currency: String {
    chosenCurrency ?? kept?.currency ?? first?.currency ?? guess?.currency
      ?? plan?.details.currency ?? Locale.current.currency?.identifier ?? "USD"
  }
  private var photo: WorldPhoto? { chosenPhoto ?? offered.first }
  private var photos: [WorldPhoto] {
    guard let own = plan?.photo else { return offered }
    return [own] + offered.filter { $0.id != own.id }
  }
  private var suggested: String {
    defaultTitle(
      all, startDay: start.map(Day.init(utc:)), in: TimeZone(identifier: zone) ?? .current)
  }

  var body: some View {
    FormSheet(
      t(plan == nil ? "form.newTrip" : "form.editTrip"), labels: formLabels, save: save,
      delete: plan.map { plan in { remove(plan) } }
    ) {
      Section {
        ForEach(places, id: \.self) { place in
          HStack(spacing: 12) {
            TupaIconView(.pin).frame(width: 22)
            VStack(alignment: .leading, spacing: 1) {
              Text(place.name).font(tupaFont(17, .semibold))
              if let detail = place.detail {
                Text(detail).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
              }
            }
            .lineLimit(1)
            Spacer()
            Button { places.removeAll { $0 == place } } label: {
              IconLabel(t("form.removePlace", ["name": place.name]), .close, size: 22)
            }
            .buttonStyle(.borderless).foregroundStyle(.muted)
          }
        }
        TextField(
          t("form.destination"), text: $query,
          prompt: places.isEmpty ? hint("form.destinationExample") : hint("common.add")
        )
        .focused($typingPlace).submitLabel(.done).autocorrectionDisabled()
        .onSubmit {
          if !typed.isEmpty { places.append(.init(name: typed)) }
          query = ""
        }
        PlaceRows(search, choose: add)
      } header: {
        Text(t("form.destination"))
      }
      Section {
        TextField(
          t("form.tripTitle"), text: $title,
          prompt: suggested.isEmpty
            ? hint("form.tripTitleExample") : Text(suggested).foregroundStyle(Color.muted))
      } header: {
        Text(t("form.tripTitle"))
      } footer: {
        if title.trimmingCharacters(in: .whitespaces).isEmpty, !suggested.isEmpty {
          Text(t("form.autoTitle", ["title": suggested]))
        }
      }
      dates
      if !photos.isEmpty {
        Section(t("form.photo")) {
          PhotoChoice(
            photos, choice: Binding(get: { photo }, set: { chosenPhoto = .some($0) }), t
          )
          .listRowInsets(.init(top: 0, leading: 0, bottom: 0, trailing: 0))
          .listRowBackground(Color.clear)
        }
      }
      Section {
        ForEach(plan?.people ?? []) { Text($0.name) }
        ForEach(Array(names.enumerated()), id: \.offset) { index, name in
          HStack {
            Text(name)
            Spacer()
            Button {
              names.remove(at: index)
            } label: {
              IconLabel(t("form.remove", ["name": name]), .close, size: 22)
            }
            .buttonStyle(.borderless).foregroundStyle(.muted)
          }
        }
        TextField(t("form.addPerson"), text: $name, prompt: hint("form.addPerson"))
          .submitLabel(.done).onSubmit {
            let next = name.trimmingCharacters(in: .whitespaces)
            if !next.isEmpty { names.append(next) }
            name = ""
          }
      } header: {
        Text(t("form.withPeople"))
      }
      if more { details } else {
        Section {
          Button(t("form.more")) { withAnimation(TupaTokens.Motion.morph) { more = true } }
        } footer: {
          let city = zone.split(separator: "/").last.map(String.init) ?? zone
          Text(
            t(
              "form.local",
              ["zone": city.replacingOccurrences(of: "_", with: " "), "currency": currency]))
        }
      }
    }
    .presentationDetents(
      // With a larger size on offer, the sheet would take it as soon as the keyboard opens.
      plan != nil ? [.large] : detent == Self.medium || detent == .large
        ? [Self.medium, .large] : [detent],
      selection: $detent
    )
    .photoPage(photo)
    .onChange(of: typingPlace) { resize() }
    .onChange(of: search.items.isEmpty) { resize() }
    .onChange(of: query) { search.look(for: query) }
    .onAppear { if plan == nil { typingPlace = true } }
    .onChange(of: scene) { scenes.preview = SceneName(scene) }
    .onDisappear { scenes.preview = nil }
    .task(id: places.first) { await findPhotos() }
  }

  private func resize() {
    guard plan == nil else { return }
    if typingPlace {
      detent = search.items.isEmpty ? Self.small : Self.suggesting
    } else if detent != .large {
      detent = Self.medium
    }
  }

  /// The place counts at once. What the map knows about it follows.
  private func add(_ item: PlaceSearch.Item) {
    let parts = item.title.split { ",，".contains($0) }
      .map { $0.trimmingCharacters(in: .whitespaces) }
    let rest = parts.dropFirst().joined(separator: ", ")
    let detail = item.detail.isEmpty ? rest : item.detail
    var place = TripDestination(
      name: parts.first ?? item.title, detail: detail.isEmpty ? nil : detail)
    let before = place
    places.append(place)
    query = ""
    typingPlace = false
    Task {
      guard let found = await search.find(item),
        let index = places.firstIndex(of: before)
      else { return }
      (place.latitude, place.longitude) = (found.latitude, found.longitude)
      (place.country, place.timeZone) = (found.country, found.timeZone)
      place.currency = found.currency
      places[index] = place
    }
  }

  private func findPhotos() async {
    guard let place = places.first else { return offered = [] }
    var words = place.name
    if let latitude = place.latitude, let longitude = place.longitude {
      words = await PlaceSearch.englishName(latitude: latitude, longitude: longitude) ?? words
    }
    let found = await session.world.photos(of: words)
    if !Task.isCancelled { offered = found }
  }

  private var dates: some View {
    Section {
      Button {
        withAnimation(TupaTokens.Motion.morph) { showsCalendar.toggle() }
        typingPlace = false
      } label: {
        HStack(spacing: 12) {
          TupaIconView(.calendar).frame(width: 22)
          if let start, let last = end ?? self.start {
            let (from, to) = (Day(utc: start), Day(utc: last))
            Text(formats.range(from, to)).font(tupaFont(17, .semibold))
            Spacer()
            Text(t("form.nights", ["count": from.days(until: to)])).foregroundStyle(.muted)
          } else {
            Text(t("form.noDates")).foregroundStyle(.muted)
            Spacer()
          }
        }
      }
      .buttonStyle(RowButton())
      if showsCalendar {
        DateRangeCalendar(
          start: $start, end: $end, locale: formats.locale)
        if start != nil {
          Button(t("form.noDates")) { (start, end) = (nil, nil) }.foregroundStyle(.muted)
        }
      }
    } header: {
      Text(t("form.dates"))
    } footer: {
      if let from = plan?.details.startDay, let start, Day(utc: start) != from {
        Text(t("form.moved"))
      }
    }
  }

  @ViewBuilder private var details: some View {
    Section {
      if photo == nil {
        Picker(
          t("form.scene"), selection: Binding(get: { scene }, set: { chosenScene = $0 })
        ) {
          ForEach(SceneChoice.allCases, id: \.self) { Text(t("scene.\($0.rawValue)")).tag($0) }
        }
      }
      Picker(t("form.timeZone"), selection: Binding(get: { zone }, set: { chosenZone = $0 })) {
        ForEach(Self.zones(with: zone), id: \.self) {
          Text($0.replacingOccurrences(of: "_", with: " ")).tag($0)
        }
      }
      .pickerStyle(.navigationLink)
      Picker(
        t("form.currency"), selection: Binding(get: { currency }, set: { chosenCurrency = $0 })
      ) {
        ForEach(Locale.commonISOCurrencyCodes, id: \.self) { code in
          Text(code + "   " + (formats.locale.localizedString(forCurrencyCode: code) ?? ""))
            .tag(code)
        }
      }
      .pickerStyle(.navigationLink)
      LabeledContent(t("form.budget")) {
        TextField(t("form.budget"), text: $budget, prompt: hint("common.optional"))
          .keyboardType(.decimalPad).multilineTextAlignment(.trailing)
      }
    }
  }

  /// The list of iOS lacks some older names that a record may hold.
  private static func zones(with zone: String) -> [String] {
    let known = TimeZone.knownTimeZoneIdentifiers
    return known.contains(zone) ? known : [zone] + known
  }

  private func save() throws -> String? {
    guard let first else { return t("error.destination") }
    let money = budget.trimmingCharacters(in: .whitespaces)
    let budgetMinor = parseAmount(money, currency)
    if !money.isEmpty, budgetMinor == nil { return t("error.budget") }

    var details = TripDetails()
    details.destination = [first.name, first.detail].compactMap(\.self).joined(separator: ", ")
    details.destinations = all
    details.startDay = start.map(Day.init(utc:))
    details.endDay = (end ?? start).map(Day.init(utc:))
    details.timeZone = zone
    details.currency = currency
    details.budgetMinor = budgetMinor
    let own = title.trimmingCharacters(in: .whitespacesAndNewlines)
    let input = TripInput(
      title: own.isEmpty ? suggested : own, details: details, scene: scene, photo: photo)
    if let photo, photo.id != plan?.photo?.id { session.world.use(photo) }
    // A name still in the field counts: people expect the main button to include it.
    let last = name.trimmingCharacters(in: .whitespaces)
    let people = names + (last.isEmpty ? [] : [last])
    if let plan {
      try store.updateTrip(plan, input)
      try store.addPeople(people, to: plan.trip)
    } else {
      let trip = try store.createTrip(input, people: [t("form.me")] + people)
      router.enter(trip.id)
    }
    return nil
  }

  private func remove(_ plan: TripPlan) {
    do {
      let undo = try store.removeTrip(plan)
      router.open = nil
      toasts.show(t("common.deleted"), undoLabel: t("common.undo")) { try? undo() }
    } catch {
      toasts.show(t("common.saveFailed"))
    }
  }
}

extension Day {
  static var today: Day { Date.now.day(in: .current) }
}
