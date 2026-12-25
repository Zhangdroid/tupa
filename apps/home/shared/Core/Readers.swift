import Foundation
import TupaRecords

/// Someone or something besides the owner that can open a thing.
public struct Reader: Hashable, Sendable, Identifiable {
  public enum Sort: String, Sendable { case person, link, app, token }
  /// `fields` is a part of a record, and `suggest` an edit that waits for the owner's yes.
  public enum Can: Int, Sendable { case fields, suggest, view, edit }
  public var id: String
  public var sort: Sort
  /// How someone got into this one zone. The rest opens more than one, and ends everywhere at once.
  public var via: Inventory.Person.Way?
  /// Missing for a token and a link. For an app the ID stands in.
  public var name: String?
  public var can: Can
  public var fields: [String] = []
  /// An invitation that nobody has accepted yet.
  public var isWaiting = false
  /// Missing when it lasts until the owner ends it.
  public var until: Date?
}

/// What a reader reaches. Everything is left out that does not narrow it.
public struct Door: Hashable, Sendable {
  var reader: Reader
  var zoneId: String?
  var types: [String]?
  var ids: [String]?
  /// The type of the one record in `ids`, where the grant says it.
  var type: String?
  /// Only zones that are one thing of this app, such as the trips.
  var header: String?
  /// Where an assistant that someone let in lives.
  var host: String?
}

private func date(_ value: JSON?) -> Date? {
  value?.double.map { Date(timeIntervalSince1970: $0 / 1000) }
}
private func texts(_ value: JSON?) -> [String]? { value?.array?.compactMap(\.string) }

/// Reads `me/authorizations`. `selections` are the exact records of one-time grants, by their ID.
public func doors(of authorizations: JSON, selections: [String: [String]] = [:]) -> [Door] {
  let endless = Date.now.addingTimeInterval(50 * 365 * 86_400)
  func until(_ value: JSON) -> Date? {
    date(value["expiresAt"]).flatMap { $0 < endless ? $0 : nil }
  }
  var doors = (authorizations["personalTokens"]?.array ?? []).compactMap { token -> Door? in
    guard let id = token["id"]?.string else { return nil }
    let can: Reader.Can = token["scope"]?.string == "write" ? .edit : .view
    return Door(
      reader: Reader(id: id, sort: .token, can: can, until: until(token)),
      zoneId: token["zoneId"]?.string)
  }
  for app in authorizations["apps"]?.array ?? [] {
    guard let appId = app["appId"]?.string else { continue }
    for grant in app["grants"]?.array ?? [] {
      func reader(_ can: Reader.Can, _ fields: [String] = []) -> Reader {
        Reader(
          id: appId, sort: .app, name: grant["connection"]?["clientName"]?.string ?? appId,
          can: can,
          fields: fields, until: until(grant))
      }
      let zoneId = grant["zoneId"]?.string
      let host = grant["connection"]?["redirectHost"]?.string
      switch grant["kind"]?.string {
      case "proposal":
        doors.append(
          Door(
            reader: reader(.suggest, texts(grant["fields"]) ?? []), zoneId: zoneId,
            ids: [grant["recordId"]?.string].compactMap(\.self), type: grant["type"]?.string))
      case "evidence":
        if let types = texts(grant["access"]?["policy"]?["recordTypes"]) {
          doors.append(Door(reader: reader(.fields), zoneId: zoneId, types: types))
        } else {
          let ids = grant["id"]?.string.flatMap { selections[$0] } ?? []
          doors.append(Door(reader: reader(.fields), zoneId: zoneId, ids: ids))
        }
      case "app":
        if let types = texts(grant["types"]), !types.isEmpty {
          doors.append(Door(reader: reader(.edit), zoneId: zoneId, types: types, host: host))
        }
        for entry in grant["access"]?.array ?? [] {
          guard let type = entry["type"]?.string else { continue }
          let fields = texts(entry["fields"])
          let can: Reader.Can =
            fields != nil ? .fields : entry["mode"]?.string == "write" ? .edit : .view
          doors.append(
            Door(reader: reader(can, fields ?? []), zoneId: zoneId, types: [type], host: host))
        }
        for entry in grant["apps"]?.array ?? [] {
          guard let app = entry["app"]?.string else { continue }
          doors.append(
            Door(
              reader: reader(entry["mode"]?.string == "write" ? .edit : .view),
              // Tools of an app reach its zones, which are told by their first record.
              header: app == "trip" ? "tupa.trip" : "app.\(app).", host: host))
        }
      // A personal view shows something of another owner, so it opens nothing here.
      default: break
      }
    }
  }
  return doors
}

/// The types that the door leads to in a zone.
private enum Opening {
  case nothing, everything
  case types([String])
}

extension Door {
  fileprivate func reach(_ zone: Inventory.Zone) -> Opening {
    if let zoneId, zoneId != zone.id { return .nothing }
    let here = zone.types.map(\.type)
    if let header {
      let opens = here.contains { header.hasSuffix(".") ? $0.hasPrefix(header) : $0 == header }
      return !zone.personal && opens ? .everything : .nothing
    }
    guard let types else { return .everything }
    let open = here.filter(types.contains)
    return open.isEmpty ? .nothing : .types(open)
  }
}

/// Who else can open one record, or a whole zone when no record is given. One line for each reader,
/// with the most that they can do.
public func readers(of zone: Inventory.Zone, doors: [Door], record: Record? = nil) -> [Reader] {
  let people = zone.people.map { person in
    Reader(
      id: person.id, sort: person.via == .link ? .link : .person, via: person.via,
      name: person.via == .link ? nil : person.name, can: person.role == .edit ? .edit : .view,
      isWaiting: person.state == .invited || person.state == .pending,
      until: person.expiresAt.map { Date(timeIntervalSince1970: Double($0) / 1000) })
  }
  var found: [Reader] = []
  for door in doors {
    switch door.reach(zone) {
    case .nothing: continue
    case .types(let types): if let record, !types.contains(record.type) { continue }
    case .everything: break
    }
    if let ids = door.ids, ids.isEmpty || record.map({ !ids.contains($0.id) }) == true { continue }
    if let at = found.firstIndex(where: { $0.sort == door.reader.sort && $0.id == door.reader.id })
    {
      if door.reader.can.rawValue > found[at].can.rawValue { found[at] = door.reader }
    } else {
      found.append(door.reader)
    }
  }
  return people + found
}

/// Who could open a record of the person if it were here, of this kind: once it is back from the bin,
/// or once it has another kind.
public func readersOnce(
  _ record: Record, as type: String? = nil, in zone: Inventory.Zone, doors: [Door]
) -> [Reader] {
  var (zone, record) = (zone, record)
  if let type { record.type = type }
  if !zone.types.contains(where: { $0.type == record.type }) {
    zone.types.append(Inventory.TypeCount(type: record.type, count: 1))
  }
  return readers(of: zone, doors: doors, record: record)
}

/// How many things someone else can open, and who. An invitation counts once someone accepts it,
/// because until then nobody can open anything with it.
public func openThings(
  _ zones: [Inventory.Zone], doors: [Door], countingInvited: Bool = false
) -> (count: Int, readers: [Reader]) {
  var count = 0
  var all: [Reader] = []
  // What lies in the bin as a whole has no first record, and nobody opens it there.
  for zone in zones where zone.personal || zone.header != nil {
    let here = readers(of: zone, doors: doors).filter { countingInvited || !$0.isWaiting }
    for reader in here
    where !all.contains(where: {
      $0.sort == reader.sort && ($0.name ?? $0.id) == (reader.name ?? reader.id)
    }) {
      all.append(reader)
    }
    guard zone.personal else {
      if !here.isEmpty { count += zone.things }
      continue
    }
    var open: Set<String> = []
    var ids: Set<String> = []
    for door in doors {
      let types: [String]
      switch door.reach(zone) {
      case .nothing: continue
      case .everything: types = zone.types.map(\.type)
      case .types(let some): types = some
      }
      if let some = door.ids { ids.formUnion(some) } else { open.formUnion(types) }
    }
    open.remove(relation)
    count += zone.types.reduce(ids.count) { open.contains($1.type) ? $0 + $1.count : $0 }
  }
  return (count, all)
}

/// Someone who can open something, and how many things that is.
public struct Reach: Identifiable, Sendable {
  public var reader: Reader
  public var count: Int
  /// All that one name goes by, so that an app, an assistant or a token can end at once.
  public var ids: [String] = []
  /// What those reach by.
  public var doors: [Door] = []
  /// What a person or a link shares.
  public var places: [Inventory.Zone] = []
  public var id: Reader { reader }

  /// Those of the zones that this person was let into.
  public func shared(among zones: [Inventory.Zone]) -> [Inventory.Zone] {
    zones.filter { zone in places.contains { $0.id == zone.id } }
  }
}

/// Everyone who can open something, with how many things that is. Who can open the most comes first.
public func reach(_ zones: [Inventory.Zone], doors: [Door]) -> [Reach] {
  // Links have no name, so all of them are one line.
  func isSame(_ one: Reader, _ other: Reader) -> Bool {
    one.sort == other.sort
      && (one.sort == .link || (one.name ?? one.id) == (other.name ?? other.id))
  }
  let alone = zones.map { zone in
    var zone = zone
    zone.people = []
    return zone
  }
  let all = openThings(zones, doors: doors, countingInvited: true).readers.reduce(into: [Reader]()) { all, reader in
    if !all.contains(where: { isSame($0, reader) }) { all.append(reader) }
  }
  return all.map { reader in
    switch reader.sort {
    case .app, .token:
      let own = doors.filter { isSame($0.reader, reader) }
      return Reach(
        reader: reader, count: openThings(alone, doors: own).count,
        ids: Set(own.map(\.reader.id)).sorted(), doors: own)
    case .person, .link:
      let shared = zones.filter { zone in
        zone.header != nil && readers(of: zone, doors: []).contains { isSame($0, reader) }
      }
      return Reach(
        reader: reader, count: openThings(shared, doors: [], countingInvited: true).count,
        places: shared)
    }
  }.sorted { $0.count > $1.count }
}

/// How many things of each kind other people, or apps and assistants, can open. Without the
/// records that were picked one by one, `total` is their sum.
public func openKinds(_ zones: [Inventory.Zone], doors: [Door], who: Who) -> (
  total: Int, kinds: [String: Int]
) {
  var kinds: [String: Int] = [:]
  var total = 0
  func add(_ type: String, _ count: Int) { kinds[describe(type).id, default: 0] += count }
  for var zone in zones {
    let all = zone.things
    let isShared = !zone.people.isEmpty
    var isOpen: (String) -> Bool = { _ in isShared }
    if who == .apps {
      let reached = doors.filter { $0.ids == nil }.map { $0.reach(zone) }
      isOpen = { type in
        reached.contains {
          switch $0 {
          case .nothing: false
          case .everything: true
          case .types(let types): types.contains(type)
          }
        }
      }
    }
    let types = zone.types.filter { isOpen($0.type) }
    for one in types where one.type != relation { add(one.type, one.count) }
    zone.types = types
    var things = zone.things
    if who == .apps {
      // Records that were picked one by one. Not every grant says what kind they are.
      var picked: [String: String?] = [:]
      for door in doors {
        guard let ids = door.ids, case .everything = door.reach(zone) else { continue }
        for id in ids { picked[id] = .some(door.type ?? picked[id] ?? nil) }
      }
      for case (let id, let type?) in picked {
        if types.contains(where: { $0.type == type }) { picked[id] = nil } else { add(type, 1) }
      }
      things = min(all, things + picked.count)
    }
    total += things
  }
  return (total, kinds)
}

/// The same for the server, to list what apps and assistants can open.
public func appScopes(_ zones: [Inventory.Zone], doors: [Door], view: Query.View) -> [Query.Scope] {
  zones.flatMap { zone -> [Query.Scope] in
    var scopes: [Query.Scope] = []
    for door in doors where door.ids?.isEmpty != true {
      let types: [String]?
      switch door.reach(zone) {
      case .nothing: continue
      case .everything: types = nil
      case .types(let some): types = some
      }
      let scope =
        view == .things && !zone.personal
        ? Query.Scope(zoneId: zone.id) : Query.Scope(zoneId: zone.id, types: types, ids: door.ids)
      if scope.types == nil, scope.ids == nil { return [scope] }
      scopes.append(scope)
    }
    return scopes
  }
}
