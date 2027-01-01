import TupaCore
import Foundation

/// An edit that waits for the server.
struct Edit: Codable, Sendable {
  var op: String
  var id: String
  var type: String?
  var patch: Payload
  var unset: [String]
  var deleted: Bool?
  var clock: String
  /// The version this edit was made on. The server requires it for money.
  var expected: String?
}

enum RecordError: Error, Equatable {
  case notFound
  case missingAttachment
  /// A payment is history. Record a reversal instead of changing it.
  case immutable
}

/// Everything this device knows about one zone: what the server confirmed, and the edits on top.
/// It is stored as one file, so a set of edits is saved completely or not at all.
struct Zone: Codable, Sendable {
  var base: [String: Record] = [:]
  var queue: [Edit] = []
  /// The name of a zone that the server does not have yet.
  var name: String?
  var cursor = 0
  var clock = ""
  /// Set in a zone of someone else. Files of this struct from older versions lack it.
  var joined: JoinedZone?
  /// Sources retained until the feed confirms the edits, by their SHA-256.
  var uploads: [String]?
  /// In a zone that holds things of many apps, the only types that this device keeps.
  var types: Set<String>?
  /// Backfill a wider projection without lowering the last confirmed server cursor.
  var scan: Int?
  var added: Set<String>?

  mutating func select(_ next: Set<String>) {
    guard types != next else { return }
    let more = next.subtracting(types ?? next).union((added ?? []).intersection(next))
    added = cursor > 0 && !more.isEmpty ? more : nil
    scan = added == nil ? nil : 0
    types = next
    let pending = Set(queue.map(\.id))
    base = base.filter { next.contains($0.value.type) || pending.contains($0.key) }
  }

  func type(of id: String) -> String? {
    base[id]?.type ?? queue.first { $0.id == id && $0.type != nil }?.type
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
    for key in Array(change.patch.keys) + change.unset { record.clocks["p:" + key] = change.clock }
    if let deleted = change.deleted {
      record.deleted = deleted
      record.clocks["deleted"] = change.clock
    }
    record.updatedAt = max(record.updatedAt, change.clock)
    record.updatedBy = account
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
      if change.type == nil {
        guard let current = view[change.id] else { throw RecordError.notFound }
        if ["tupa.repayment", "tupa.repaymentReversal"].contains(current.type) {
          throw RecordError.immutable
        }
        if current.type == "tupa.purchase" { change.expected = current.updatedAt }
      }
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

  /// Whether the server's copy already includes this edit, or a newer one of the same fields.
  func confirms(_ change: Edit) -> Bool {
    guard let record = base[change.id], record.updatedAt >= change.clock else { return false }
    let keys =
      (Array(change.patch.keys) + change.unset).map { "p:" + $0 }
      + (change.deleted == nil ? [] : ["deleted"])
    return keys.allSatisfy { record.clocks[$0, default: ""] >= change.clock }
  }
}
