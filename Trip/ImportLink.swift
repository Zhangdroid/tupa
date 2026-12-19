import Compression
import MapKit
import SwiftUI

/// Links made by Tupa's assistant tools: `https://tupa.one/i#3.<data>`. The data is
/// JSON, compressed with raw DEFLATE and written as unpadded base64url. The format
/// is defined in packages/core/src/link.ts.
enum TupaLink {
  static let version = 3
  private static let maxJSON = 1_000_000

  enum Failure: Error {
    case newerVersion, damaged
  }

  /// `https://tupa.one/i#…`, or the same link under the app's scheme, `tupa://i#…`.
  static func isImport(_ url: URL) -> Bool {
    let host = url.host()?.lowercased() ?? ""
    let path = url.path().trimmingCharacters(in: CharacterSet(charactersIn: "/"))
    if url.scheme?.lowercased() == "tupa" { return host == "i" || (host.isEmpty && path == "i") }
    return (host == "tupa.one" || host.hasSuffix(".tupa.one")) && path == "i"
  }

  static func decode(_ url: URL) throws -> LinkPayload {
    guard let fragment = url.fragment(percentEncoded: false),
      let dot = fragment.firstIndex(of: "."), let version = Int(fragment[..<dot]), version >= 1
    else { throw Failure.damaged }
    guard version <= Self.version else { throw Failure.newerVersion }
    var text = String(fragment[fragment.index(after: dot)...])
      .replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    text += String(repeating: "=", count: (4 - text.count % 4) % 4)
    guard let compressed = Data(base64Encoded: text), !compressed.isEmpty else {
      throw Failure.damaged
    }
    do {
      return try JSONDecoder().decode(LinkPayload.self, from: inflate(compressed))
    } catch {
      throw Failure.damaged
    }
  }

  private static func inflate(_ data: Data) throws -> Data {
    // One spare byte tells a payload that fills the buffer from one that overflows it.
    let capacity = maxJSON + 1
    var output = Data(count: capacity)
    let size = output.withUnsafeMutableBytes { out in
      data.withUnsafeBytes { input in
        compression_decode_buffer(
          out.bindMemory(to: UInt8.self).baseAddress!, capacity,
          input.bindMemory(to: UInt8.self).baseAddress!, data.count, nil, COMPRESSION_ZLIB)
      }
    }
    guard size > 0, size <= maxJSON else { throw Failure.damaged }
    return output.prefix(size)
  }

  /// The trip an addition most likely belongs to: the one the link names, else one whose
  /// dates overlap, else the one under way, else the next one, else the latest.
  static func pick(_ trips: [Trip], hint: LinkHint?, now: Date) -> Trip.ID? {
    if let title = hint?.title?.trimmingCharacters(in: .whitespaces).lowercased(),
      let named = trips.first(where: {
        $0.title.trimmingCharacters(in: .whitespaces).lowercased() == title
      })
    {
      return named.id
    }
    if let start = hint?.start {
      let end = hint?.end ?? start
      if let overlapping = trips.first(where: {
        $0.undated != true && day($0.start, $0.calendar) <= end && day($0.end, $0.calendar) >= start
      }) {
        return overlapping.id
      }
    }
    let dated = trips.filter { $0.undated != true }.sorted { $0.start < $1.start }
    return
      (dated.first { $0.start <= now && $0.calendar.startOfDay(for: now) <= $0.end }
      ?? dated.first { $0.start > now } ?? dated.last ?? trips.first)?.id
  }

  private static func day(_ date: Date, _ calendar: Calendar) -> String {
    let parts = calendar.dateComponents([.year, .month, .day], from: date)
    return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
  }
}

// MARK: - Payload

struct LinkPayload: Decodable {
  enum Kind: String, Decodable { case trip, add, bookings, expenses }
  var type: Kind
  var trip: LinkTrip?
  var hint: LinkHint?
  var items: [LinkItem] = []
  var expenses: [LinkExpense] = []

  private enum CodingKeys: String, CodingKey { case type, trip, items, expenses }
  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    type = try c.decode(Kind.self, forKey: .type)
    if type == .trip {
      trip = try c.decode(LinkTrip.self, forKey: .trip)
    } else {
      hint = try c.decodeIfPresent(LinkHint.self, forKey: .trip)
    }
    items = try c.decodeIfPresent([LinkItem].self, forKey: .items) ?? []
    expenses = try c.decodeIfPresent([LinkExpense].self, forKey: .expenses) ?? []
  }
}

struct LinkHint: Decodable {
  var title: String?
  var start: String?
  var end: String?
}

struct LinkPlace: Decodable {
  var name: String?
  var code: String?
  var address: String?
  var terminal: String?
  var lat: Double?
  var lng: Double?
  var label: String? { code ?? name ?? address }
}

struct LinkMoney: Decodable {
  var amount: Double
  var currency: String
}

struct LinkItem: Decodable {
  var kind: String
  var title: String
  var start: String?
  var end: String?
  var startTz: String?
  var endTz: String?
  var status: String?
  var timeOfDay: String?
  var durationMinutes: Int?
  var confirmation: String?
  var provider: String?
  var price: LinkMoney?
  var url: String?
  var notes: String?
  var place: LinkPlace?
  var carrier: String?
  var number: String?
  var from: LinkPlace?
  var to: LinkPlace?
  var seat: String?
  var room: String?
}

struct LinkDay: Decodable {
  var date: String
  var items: [LinkItem]
}

struct LinkTraveler: Decodable { var name: String }

struct LinkTrip: Decodable {
  var title: String
  var destination: String?
  var start: String?
  var end: String?
  var tz: String?
  var currency: String?
  var travelers: [LinkTraveler]?
  var days: [LinkDay]?
  var ideas: [LinkItem]?
}

struct LinkShare: Decodable {
  var name: String
  var share: Double?
  var amount: Double?
}

struct LinkExpense: Decodable {
  var title: String
  var amount: Double
  var currency: String
  var date: String?
  var time: String?
  var paidBy: String?
  var split: [LinkShare]?
}

// MARK: - Conversion

extension TupaLink {
  /// A whole trip from a `trip` link, with the person using the app among its travelers.
  static func trip(_ link: LinkTrip, profile: Profile) -> Trip {
    let zone = link.tz.flatMap(TimeZone.init(identifier:)) ?? .current
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = zone
    let start = link.start.flatMap { moment($0, zone: zone, hour: 0) }
    let end = link.end.flatMap { moment($0, zone: zone, hour: 0) }
    let first = start ?? calendar.startOfDay(for: Date())
    var travelers = (link.travelers ?? []).map { Traveler(name: $0.name) }
    let me = profile.name.trimmingCharacters(in: .whitespaces)
    if let index = travelers.firstIndex(where: {
      !me.isEmpty && $0.name.localizedCaseInsensitiveCompare(me) == .orderedSame
    }) {
      travelers[index].emoji = profile.emoji
      travelers[index].photo = profile.photo
    } else {
      travelers.insert(Traveler(name: me, emoji: profile.emoji, photo: profile.photo), at: 0)
    }
    let items = (link.days ?? []).flatMap { day in
      day.items.map { stop($0, onDate: day.date, zone: zone, fallback: first, idea: false) }
    }
    let ideas = (link.ideas ?? []).map {
      stop($0, onDate: nil, zone: zone, fallback: first, idea: true)
    }
    return Trip(
      title: link.title, city: link.destination ?? "", start: first, end: max(first, end ?? first),
      timeZone: zone.identifier, travelers: travelers, items: items, ideas: ideas,
      currency: link.currency?.uppercased() ?? Locale.current.currency?.identifier ?? "USD",
      undated: start == nil ? true : nil)
  }

  /// Adds bookings, plans and ideas to a trip, skipping ones it already has.
  static func add(_ items: [LinkItem], to trip: inout Trip) -> Int {
    let zone = TimeZone(identifier: trip.timeZone) ?? .current
    var added = 0
    for item in items {
      let idea = item.start == nil
      let new = stop(item, onDate: nil, zone: zone, fallback: trip.start, idea: idea)
      let list = idea ? trip.ideas : trip.items
      let known = list.contains {
        $0.title.localizedCaseInsensitiveCompare(new.title) == .orderedSame
          && (idea || trip.calendar.isDate($0.date, inSameDayAs: new.date))
      }
      guard !known else { continue }
      if idea { trip.ideas.append(new) } else { trip.items.append(new) }
      added += 1
    }
    return added
  }

  /// Adds expenses to a trip. Names that match no traveler become new travelers.
  static func add(_ expenses: [LinkExpense], to trip: inout Trip, profile: Profile) -> Int {
    let zone = TimeZone(identifier: trip.timeZone) ?? .current
    func traveler(_ name: String) -> UUID {
      let clean = name.trimmingCharacters(in: .whitespaces)
      if let found = trip.travelers.first(where: {
        $0.name.localizedCaseInsensitiveCompare(clean) == .orderedSame
      }) {
        return found.id
      }
      let new = Traveler(name: clean)
      trip.travelers.append(new)
      return new.id
    }
    var added = 0
    for item in expenses {
      guard let amount = Decimal(string: "\(item.amount)"), amount > 0 else { continue }
      let payer =
        item.paidBy.map(traveler)
        ?? trip.travelers.first(where: { $0.name == profile.name })?.id
        ?? trip.travelers.first?.id ?? traveler(profile.name.isEmpty ? "Me" : profile.name)
      let participants = item.split?.map { traveler($0.name) } ?? trip.travelers.map(\.id)
      var shares: [String: Decimal]?
      if let split = item.split, split.allSatisfy({ $0.amount != nil }) {
        shares = Dictionary(
          uniqueKeysWithValues: zip(participants, split).map {
            ($0.uuidString, Decimal(string: "\($1.amount!)") ?? 0)
          })
      } else if let split = item.split, split.contains(where: { $0.share != nil }) {
        let total = split.reduce(0) { $0 + ($1.share ?? 1) }
        shares = Dictionary(
          uniqueKeysWithValues: zip(participants, split).map {
            ($0.uuidString, amount * (Decimal(string: "\($1.share ?? 1)") ?? 1) / Decimal(total))
          })
      }
      let date =
        item.date.flatMap { day in
          moment(item.time.map { "\(day)T\($0)" } ?? day, zone: zone, hour: 12)
        } ?? Date()
      let code = item.currency.uppercased()
      let known = trip.expenses.contains {
        $0.title == item.title && $0.amount == amount && $0.currency == code
          && trip.calendar.isDate($0.date, inSameDayAs: date)
      }
      guard !known else { continue }
      trip.expenses.append(
        Expense(
          title: item.title, amount: amount, payer: payer, participants: participants,
          date: date, currency: code, settlement: false, shares: shares))
      added += 1
    }
    return added
  }

  static func stop(
    _ item: LinkItem, onDate: String?, zone: TimeZone, fallback: Date, idea: Bool
  ) -> Stop {
    let kinds = [
      "flight": "Flight", "lodging": "Lodging", "restaurant": "Restaurant",
      "activity": "Activity", "transport": "Transport", "note": "Note",
    ]
    let lodging = item.kind == "lodging"
    let hour =
      ["morning": 9, "afternoon": 14, "evening": 19, "night": 21][item.timeOfDay ?? ""]
      ?? (lodging ? 15 : 9)
    let startZone = item.startTz.flatMap(TimeZone.init(identifier:)) ?? zone
    let startText = item.start.map { $0.contains("-") ? $0 : "\(onDate ?? "")T\($0)" } ?? onDate
    let fallbackDay: Date = {
      var calendar = Calendar(identifier: .gregorian)
      calendar.timeZone = zone
      return calendar.date(bySettingHour: hour, minute: 0, second: 0, of: fallback) ?? fallback
    }()
    let date = startText.flatMap { moment($0, zone: startZone, hour: hour) } ?? fallbackDay
    let endZone = item.endTz.flatMap(TimeZone.init(identifier:)) ?? startZone
    let startDay = startText.map { String($0.prefix(10)) }
    let end =
      item.end.flatMap {
        moment($0.contains("-") ? $0 : "\(startDay ?? "")T\($0)", zone: endZone, hour: lodging ? 11 : 18)
      } ?? item.durationMinutes.map { date.addingTimeInterval(Double($0) * 60) }

    let travel = item.kind == "flight" || item.kind == "transport"
    var location = ""
    if travel {
      location = [item.from?.label, item.to?.label].compactMap { $0 }.joined(separator: " → ")
    } else if let place = item.place {
      let name = place.name ?? ""
      let address = place.address ?? ""
      location =
        address.isEmpty || address.localizedCaseInsensitiveContains(name)
        ? (address.isEmpty ? name : address) : "\(name), \(address)"
    }
    var stop = Stop(title: item.title, date: date)
    stop.kind = kinds[item.kind] ?? "Activity"
    stop.location = location
    stop.notes = item.notes ?? ""
    stop.carrier = item.carrier
    stop.number = item.number
    stop.seat = item.seat
    stop.provider = item.provider
    stop.room = item.room
    stop.link = item.url
    if let money = item.price, let amount = Decimal(string: "\(money.amount)") {
      stop.price = amount
      stop.priceCurrency = money.currency.uppercased()
    }
    stop.confirmation = item.confirmation
    stop.status =
      ["booked": "Booked", "planned": "Planned", "maybe": "Maybe"][item.status ?? ""]
      ?? (idea ? "Maybe" : item.confirmation != nil ? "Booked" : "Planned")
    stop.end = end
    if !travel {
      stop.latitude = item.place?.lat
      stop.longitude = item.place?.lng
    }
    return stop
  }

  /// `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`, as local time in a zone.
  private static func moment(_ text: String, zone: TimeZone, hour: Int) -> Date? {
    let parts = text.split(separator: "T")
    let date = parts.first?.split(separator: "-").compactMap { Int($0) } ?? []
    guard date.count == 3 else { return nil }
    var components = DateComponents(year: date[0], month: date[1], day: date[2], hour: hour)
    if parts.count == 2 {
      let time = parts[1].split(separator: ":").compactMap { Int($0) }
      guard time.count >= 2 else { return nil }
      components.hour = time[0]
      components.minute = time[1]
    }
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = zone
    return calendar.date(from: components)
  }

  /// Fills in a new trip's coordinates from its destination, for weather and the map.
  @MainActor static func locate(_ id: Trip.ID, in trips: Binding<[Trip]>) async {
    guard let trip = trips.wrappedValue.first(where: { $0.id == id }), !trip.city.isEmpty,
      trip.latitude == nil
    else { return }
    let request = MKLocalSearch.Request()
    request.naturalLanguageQuery = trip.city
    request.resultTypes = .address
    guard let item = try? await MKLocalSearch(request: request).start().mapItems.first,
      let index = trips.wrappedValue.firstIndex(where: { $0.id == id })
    else { return }
    trips.wrappedValue[index].latitude = item.location.coordinate.latitude
    trips.wrappedValue[index].longitude = item.location.coordinate.longitude
  }
}

// MARK: - Preview

struct LinkImport: Identifiable {
  let id = UUID()
  let payload: LinkPayload
}

struct LinkImportSheet: View {
  let payload: LinkPayload
  @Binding var trips: [Trip]
  let profile: Profile
  @Environment(\.tripNow) private var now
  @Environment(\.dismiss) private var dismiss
  @ViewState private var target: Trip.ID?
  @ViewState private var preview: Trip?

  var body: some View {
    NavigationStack {
      List {
        if let preview {
          Section {
            VStack(alignment: .leading, spacing: 4) {
              Text(preview.title).font(.custom("Tupa-Display", size: 22))
              if preview.undated != true {
                Text(
                  preview.start.formatted(style(preview, .dateTime.month().day())) + " – "
                    + preview.end.formatted(style(preview, .dateTime.month().day().year()))
                ).foregroundStyle(.secondary)
              }
              if !preview.city.isEmpty { Text(preview.city).foregroundStyle(.secondary) }
            }.padding(.vertical, 4)
          }
          rows(preview)
        } else if trips.isEmpty {
          Text("Create a trip first, then open this link again.").foregroundStyle(.secondary)
        } else {
          Section {
            Picker("Add to", selection: $target) {
              ForEach(trips) { Text($0.title).tag(Optional($0.id)) }
            }
          }
          if payload.type == .expenses {
            Section("Expenses") {
              ForEach(Array(payload.expenses.enumerated()), id: \.offset) { _, expense in
                HStack {
                  Text(expense.title)
                  Spacer()
                  Text(
                    (Decimal(string: "\(expense.amount)") ?? 0).formatted(
                      .currency(code: expense.currency.uppercased()))
                  ).monospacedDigit().foregroundStyle(.secondary)
                }
              }
            }
          } else {
            Section("Plans") {
              let trip = trips.first { $0.id == target } ?? trips[0]
              ForEach(Array(payload.items.enumerated()), id: \.offset) { _, item in
                VStack(alignment: .leading, spacing: 2) {
                  Text(item.title)
                  if item.start == nil {
                    Text("Idea").font(.caption).foregroundStyle(.secondary)
                  } else {
                    let zone = TimeZone(identifier: trip.timeZone) ?? .current
                    let stop = TupaLink.stop(
                      item, onDate: nil, zone: zone, fallback: trip.start, idea: false)
                    Text(
                      stop.date.formatted(
                        style(trip, item.start?.contains("T") == true
                          ? .dateTime.month().day().hour().minute() : .dateTime.month().day()))
                    ).font(.caption).foregroundStyle(.secondary)
                  }
                }
              }
            }
          }
        }
      }
      .navigationTitle(preview == nil ? "Add from link" : "Import trip")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          Button("Import") { save() }.fontWeight(.semibold)
            .disabled(preview == nil && target == nil)
        }
      }
    }
    .onAppear {
      if let trip = payload.trip {
        preview = TupaLink.trip(trip, profile: profile)
      } else {
        target = TupaLink.pick(trips, hint: payload.hint, now: now)
      }
    }
  }

  /// Dates read in the trip's own time zone, as everywhere else in the app.
  private func style(_ trip: Trip, _ base: Date.FormatStyle) -> Date.FormatStyle {
    var style = base
    style.timeZone = trip.calendar.timeZone
    return style
  }

  @ViewBuilder private func rows(_ trip: Trip) -> some View {
    if !trip.items.isEmpty {
      Section("Plans") {
        ForEach(trip.items) { stop in
          VStack(alignment: .leading, spacing: 2) {
            Text(stop.title)
            Text(stop.date.formatted(style(trip, .dateTime.month().day().hour().minute())))
              .font(.caption).foregroundStyle(.secondary)
          }
        }
      }
    }
    if !trip.ideas.isEmpty {
      Section("Ideas") { ForEach(trip.ideas) { Text($0.title) } }
    }
  }

  private func save() {
    if let preview {
      trips.append(preview)
      let id = preview.id
      let binding = $trips
      Task { await TupaLink.locate(id, in: binding) }
    } else if let target, let index = trips.firstIndex(where: { $0.id == target }) {
      if payload.type == .expenses {
        _ = TupaLink.add(payload.expenses, to: &trips[index], profile: profile)
      } else {
        _ = TupaLink.add(payload.items, to: &trips[index])
      }
    }
    dismiss()
  }
}
