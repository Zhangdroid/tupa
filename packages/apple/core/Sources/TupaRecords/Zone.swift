import TupaCore
import Foundation

/// An edit that waits for the server.
struct Edit: Codable, Sendable, Equatable {
  var op: String
  var id: String
  var type: String?
  var patch: Payload
  var unset: [String]
  var deleted: Bool?
  var clock: String
  /// Previous revision for a guarded change to a shared fact.
  var expected: String?

  func stamp(_ clocks: inout [String: String]) {
    for key in patch.keys { clocks["p:" + key] = clock }
    for key in unset { clocks["p:" + key] = clock }
    if deleted != nil { clocks["deleted"] = clock }
  }
}

enum RecordError: Error, Equatable {
  case invalidPatch
  case notFound
  case missingAttachment
  /// A payment is history. Record a reversal instead of changing it.
  case immutable
}

/// Everything this device knows about one zone: what the server confirmed, and the edits on top.
/// SQLite commits edits, clocks, the cursor and upload references together.
struct Zone: Codable, Sendable {
  var base: [String: Record] = [:]
  var queue: [Edit] = []
  /// The name of a zone that the server does not have yet.
  var name: String?
  var cursor = 0
  var checkpoint: String?
  var clock = ""
  /// Set in a zone of someone else. Files of this struct from older versions lack it.
  var joined: JoinedZone?
  /// Sources retained until the feed confirms the edits, by their SHA-256.
  var uploads: [String]?
  /// Held record IDs survive restarts and temporary loss of membership.
  var paused: Set<String>?
  /// In a zone that holds things of many apps, the only types that this device keeps.
  var types: Set<String>?
  /// Backfill a wider projection without lowering the last confirmed server cursor.
  var scan: Int?
  var added: Set<String>?

  mutating func select(_ next: Set<String>) {
    guard types != next else { return }
    let more = next.filter { type in
      tupa_backfill(
        Int64(cursor), types.map { $0.contains(type) ? 1 : 0 } ?? -1,
        added?.contains(type) == true ? 1 : 0) == 1
    }
    added = more.isEmpty ? nil : more
    scan = added == nil ? nil : 0
    types = next
    let pending = Set(queue.map(\.id))
    base = base.filter { next.contains($0.value.type) || pending.contains($0.key) }
  }

  func type(of id: String) -> String? {
    base[id]?.type ?? queue.first { $0.id == id && $0.type != nil }?.type
  }

  /// Called only with the ordered edits of one record.
  static func revisionConflict(_ edits: [Edit], confirmed: String?) -> Bool {
    let expected = edits.first?.expected
    return tupa_conflict(
      expected == nil ? 0 : 1, expected == confirmed ? 1 : 0,
      edits.contains { $0.clock == confirmed } ? 1 : 0) == 1
  }

  /// Live records, with the waiting edits applied.
  func records(_ zoneId: String, account: String) -> [String: Record] {
    var result = base
    for change in queue { Self.apply(change, to: &result, zoneId: zoneId, account: account) }
    return result
  }

  private static func apply(
    _ change: Edit, to records: inout [String: Record], zoneId: String, account: String
  ) {
    var record =
      records[change.id]
      ?? Record(
        id: change.id, zoneId: zoneId, type: change.type ?? "",
        createdAt: timestamp(change.clock), updatedAt: change.clock, updatedBy: account,
        payload: [:])
    for (key, value) in change.patch { record.payload[key] = value }
    for key in change.unset { record.payload[key] = nil }
    change.stamp(&record.clocks)
    let order: Int32 = change.clock < record.updatedAt ? -1 : change.clock == record.updatedAt ? 0 : 1
    let plan = tupa_overlay(record.deleted ? 1 : 0, change.deleted.map { $0 ? 1 : 0 } ?? -1, order)
    record.deleted = plan & 1 != 0
    if plan & 4 != 0 {
      record.updatedAt = change.clock
      record.updatedBy = account
    }
    records[change.id] = record
  }

  private static func timestamp(_ clock: String) -> String {
    let time = Date(timeIntervalSince1970: (Double(clock.prefix(13)) ?? 0) / 1000)
    return time.formatted(.iso8601.year().month().day().time(includingFractionalSeconds: true))
      + "Z"
  }

  mutating func append(_ writes: [Write], zoneId: String, account: String, device: String) throws
    -> [String]
  {
    var next = self
    var view = records(zoneId, account: account)
    var created: [String] = []
    for write in writes {
      var change = Edit(
        op: uuid7(), id: "", patch: [:], unset: [], clock: Self.tick(next.clock, device))
      switch write {
      case .create(let type, let payload, let id, _):
        change.id = id ?? uuid7()
        change.type = type
        change.patch = payload
        created.append(change.id)
      case .update(let id, let patch, let unset, _):
        change.id = id
        change.patch = patch
        change.unset = unset
      case .remove(let id):
        change.id = id
        change.deleted = true
      case .restore(let id):
        change.id = id
        change.deleted = false
      }
      let overlap = change.unset.contains { change.patch[$0] != nil }
      guard tupa_patch(Int32(change.patch.count), Int32(change.unset.count), overlap ? 1 : 0) == 1
      else { throw RecordError.invalidPatch }
      if let current = view[change.id] {
        let selected = !current.type.hasPrefix("tupa.") &&
          (current.payload["personalSelectionV1"] != nil || change.patch["personalSelectionV1"] != nil)
        switch revision(current.type, selected: selected) {
        case 1: change.expected = current.updatedAt
        case 2: throw RecordError.immutable
        default: break
        }
      } else if change.type == nil { throw RecordError.notFound }
      next.clock = change.clock
      next.queue.append(change)
      Self.apply(change, to: &view, zoneId: zoneId, account: account)
    }
    self = next
    return created
  }

  /// A clock that never runs backwards: milliseconds, a counter and the device.
  static func tick(_ previous: String, _ device: String) -> String {
    let last = Int64(previous.prefix(13)) ?? 0
    let counter = Int32(previous.dropFirst(14).prefix(6)) ?? 0
    let next = UInt64(bitPattern: tupa_tick(last, counter, Int64(Date().timeIntervalSince1970 * 1000)))
    let padded = String((next & 0xfffff) + 1_000_000).dropFirst()
    return "\(next >> 20)-\(padded)-\(device)"
  }

  /// A review uses the last pending write per key. Confirmation checks each edit separately.
  static func fieldEvidence(_ edits: [Edit], confirmed: Record?, lost: ((String) -> Void)? = nil) -> Int32 {
    var clocks: [String: String] = [:]
    for edit in edits { edit.stamp(&clocks) }
    var keys: [String] = []
    var orders: Int32 = 0
    var result: Int32 = 0
    func flush() {
      let mask = tupa_fields(orders, Int32(keys.count))
      result |= mask
      if let lost {
        for (index, key) in keys.enumerated() where mask & (1 << index) != 0 { lost(key) }
      }
      keys.removeAll(keepingCapacity: true)
      orders = 0
    }
    for (key, clock) in clocks {
      let remote = confirmed?.clocks[key] ?? ""
      let order: Int32 = remote < clock ? 0 : remote == clock ? 1 : 2
      orders |= order << (2 * keys.count)
      keys.append(key)
      if keys.count == 15 { flush() }
    }
    if !keys.isEmpty { flush() }
    return result
  }

  func confirmation(_ batch: [Edit]) -> Int32 {
    var pending = Set(queue.map(\.op))
    var mask: Int32 = 0
    for (slot, change) in batch.enumerated() {
      let record = base[change.id]
      let revision = record?.updatedAt ?? ""
      mask = tupa_confirm(
        mask, Int32(slot), pending.remove(change.op) == nil ? 0 : 1,
        revision < change.clock ? -1 : revision == change.clock ? 0 : 1,
        Self.fieldEvidence([change], confirmed: record))
    }
    return mask
  }
}
