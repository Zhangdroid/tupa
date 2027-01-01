import Foundation
import TupaRecords

extension Record {
  /// Nothing for what is not a file of its own.
  public var fileType: FileType? {
    payload["assetId"]?.string == nil ? nil : FileType(rawValue: type)
  }
}

extension DataServer {
  /// Gives a file another kind. A record keeps its type for good, so a new one takes over all that it
  /// says, with the day it was added, and the old one goes. Trying again after a failure goes on
  /// where it stopped. Gives the ID of the new record back.
  @discardableResult
  public func refile(_ record: Record, as type: FileType) async throws -> String {
    let source = record.source
    var before: Record?
    if let source { before = try await find(source: source, type: type, zone: record.zoneId) }
    var payload = record.payload
    if payload["addedAt"] == nil { payload["addedAt"] = .string(record.createdAt) }
    let next = before?.id ?? uuid7()
    var change: Payload = [
      "id": .string(next), "op": .string(uuid7()), "patch": .object(payload),
    ]
    if before != nil {
      change["deleted"] = false
    } else {
      change["type"] = .string(type.rawValue)
      if let source { change["source"] = .string(source) }
    }
    try await create(change, zone: record.zoneId)
    try await delete(record, isWhole: false)
    // Everything is in the new one. If this fails, the old one waits in the bin.
    try? await erase(record)
    return next
  }

  /// Gives a file another name.
  public func rename(_ record: Record, to title: String) async throws {
    let change: Payload = [
      "id": .string(record.id), "op": .string(uuid7()), "patch": .object(["title": .string(title)]),
    ]
    try await create(change, zone: record.zoneId)
  }

  /// One record as the server has it now.
  public func record(_ id: String, zone: String) async throws -> Record {
    let data = try await send("records/" + id, "GET", zone, nil)
    guard let record = try? JSONDecoder().decode(Record.self, from: data) else {
      throw DataFailure.invalid
    }
    return record
  }
}
