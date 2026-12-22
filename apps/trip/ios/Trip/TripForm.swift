import SwiftUI
import TripCore
import TupaRecords
import TupaScenes
import TupaTokens
import TupaUI

@MainActor let formLabels = FormLabels(
  cancel: t("common.cancel"), save: t("common.save"), delete: t("common.delete"),
  failed: t("common.saveFailed"))

/// A new trip needs only a place. The place suggests the local time, the money and the picture, and
/// the picture behind the sheet changes while it is typed.
struct TripForm: View {
  let plan: TripPlan?
  @Environment(RecordStore.self) private var store
  @Environment(Router.self) private var router
  @Environment(SceneHost.self) private var scenes
  @Environment(Toasts.self) private var toasts
  @State private var destination: String
  @State private var title: String
  @State private var start: Date?
  @State private var end: Date?
  @State private var names: [String] = []
  @State private var name = ""
  @State private var budget: String
  // Nil follows the destination.
  @State private var chosenScene: SceneChoice?
  @State private var chosenZone: String?
  @State private var chosenCurrency: String?
  @State private var more = false
  @FocusState private var typingPlace: Bool
  @State private var detent: PresentationDetent

  // Above the keyboard only the place shows, so the picture stays in view while it changes.
  private static let small = PresentationDetent.height(172)
  private static let medium = PresentationDetent.fraction(0.64)

  init(plan: TripPlan?) {
    self.plan = plan
    _detent = State(initialValue: plan == nil ? Self.small : .large)
    let known = plan?.details
    _destination = State(initialValue: known?.destination ?? "")
    _title = State(initialValue: plan?.title ?? "")
    _start = State(initialValue: known?.startDay?.date)
    _end = State(initialValue: known?.endDay?.date)
    _chosenScene = State(initialValue: plan?.scene)
    _chosenZone = State(initialValue: known?.timeZone)
    _chosenCurrency = State(initialValue: known?.currency)
    let amount = known?.budgetMinor.flatMap { minor in
      known?.currency.map { amountText(minor, $0) }
    }
    _budget = State(initialValue: amount ?? "")
  }

  private var guess: PlaceGuess? { PlaceGuess(destination) }
  private var scene: SceneChoice { chosenScene ?? guess?.scene ?? .arch }
  private var zone: String { chosenZone ?? guess?.timeZone ?? TimeZone.current.identifier }
  private var currency: String {
    chosenCurrency ?? guess?.currency ?? Locale.current.currency?.identifier ?? "USD"
  }
  private var place: String { destination.trimmingCharacters(in: .whitespacesAndNewlines) }

  var body: some View {
    FormSheet(
      t(plan == nil ? "form.newTrip" : "form.editTrip"), labels: formLabels, save: save,
      delete: plan.map { plan in { remove(plan) } }
    ) {
      Section {
        TextField(
          t("form.destination"), text: $destination, prompt: hint("form.destinationExample"))
          .focused($typingPlace).submitLabel(.done)
      } header: {
        Text(t("form.destination"))
      }
      Section {
        OptionalDateRow(
          t("form.start"), date: $start, components: .date, empty: t("form.noDates"),
          clear: t("form.noDates"), suggestion: Day.today.date)
        OptionalDateRow(
          t("form.end"), date: $end, components: .date, empty: t("form.noDates"),
          clear: t("form.noDates"), suggestion: start ?? Day.today.date,
          from: start ?? .distantPast)
      } footer: {
        if let from = plan?.details.startDay, let start, Day(utc: start) != from {
          Text(t("form.moved"))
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
        TextField(t("form.addPerson"), text: $name, prompt: hint("form.addPerson")).submitLabel(.done).onSubmit {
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
      plan != nil ? [.large] : detent == Self.small ? [Self.small] : [Self.medium, .large],
      selection: $detent
    )
    .onChange(of: typingPlace) {
      if plan == nil { detent = typingPlace ? Self.small : Self.medium }
    }
    .onAppear { if plan == nil { typingPlace = true } }
    .onChange(of: scene) { scenes.preview = SceneName(scene) }
    .onChange(of: start) {
      if let start, let end, end < start { self.end = start }
    }
    .onDisappear { scenes.preview = nil }
  }

  @ViewBuilder private var details: some View {
    Section {
      TextField(
        t("form.titleOptional"), text: $title, prompt: hint("form.titleExample"))
    } header: {
      Text(t("form.titleOptional"))
    }
    Section {
      Picker(
        t("form.scene"), selection: Binding(get: { scene }, set: { chosenScene = $0 })
      ) {
        ForEach(SceneChoice.allCases, id: \.self) { Text(t("scene.\($0.rawValue)")).tag($0) }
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
    if place.isEmpty, plan == nil { return t("error.destination") }
    let money = budget.trimmingCharacters(in: .whitespaces)
    let budgetMinor = parseAmount(money, currency)
    if !money.isEmpty, budgetMinor == nil { return t("error.budget") }
    if let start, let end, end < start { return t("error.dates") }

    var details = TripDetails()
    details.destination = place.isEmpty ? nil : place
    // An end alone says little, so it becomes a trip of one day.
    details.startDay = (start ?? end).map(Day.init(utc:))
    details.endDay = (end ?? start).map(Day.init(utc:))
    details.timeZone = zone
    details.currency = currency
    details.budgetMinor = budgetMinor
    let own = title.trimmingCharacters(in: .whitespacesAndNewlines)
    let input = TripInput(
      title: !own.isEmpty ? own : !place.isEmpty ? place : plan?.title ?? "", details: details,
      scene: scene)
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
