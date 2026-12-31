import Foundation
import TupaRecords

/// Why a request had no answer that can be used. `code` is the word of the server.
public enum DataFailure: Error, Equatable, Sendable {
  case offline, signedOut, invalid
  case refused(status: Int, code: String)
}

/// The calls behind the pages. `send` works as the signed-in person, and `path` starts after `/v1/`.
public struct DataServer: Sendable {
  public typealias Send =
    @Sendable (
      _ path: String, _ method: String, _ zone: String?, _ body: Data?
    ) async throws -> Data
  let send: Send
  public init(send: @escaping Send) { self.send = send }

  /// The same question always has the same bytes.
  private static func encode(_ value: some Encodable) throws -> Data {
    let encoder = JSONEncoder()
    encoder.outputFormatting = .sortedKeys
    return try encoder.encode(value)
  }
  private func read<Answer: Decodable>(
    _ path: String, _ body: (some Encodable)? = Optional<String>.none
  ) async throws -> Answer {
    let data = try await send(
      path, body == nil ? "GET" : "POST", nil, body.map { try Self.encode($0) })
    do { return try JSONDecoder().decode(Answer.self, from: data) } catch {
      throw DataFailure.invalid
    }
  }

  public func recovery() async throws -> RecoveryStatus { try await read("me/server/recovery") }
  public func checkStorage() async throws -> StorageCheck {
    try await read("me/server/check", [String: String]())
  }

  public func inventory() async throws -> Inventory { try await read("me/data") }
  public func records(_ query: Query) async throws -> Page {
    try await read("me/data/records", query)
  }

  private struct BinQuery: Encodable {
    var zoneId: String?
    var after: Page.Cursor?
    var limit = 100
  }
  /// Deleted things, the last one first. With a zone, what went with that trip.
  public func bin(zoneId: String? = nil, after: Page.Cursor? = nil) async throws -> Page {
    try await read("me/data/bin", BinQuery(zoneId: zoneId, after: after))
  }

  /// Who can open what, besides the people in the inventory.
  public func doors() async throws -> [Door] {
    let known: JSON = try await read("me/authorizations")
    let grants = (known["apps"]?.array ?? []).flatMap { $0["grants"]?.array ?? [] }
    var selections: [String: [String]] = [:]
    if grants.contains(where: { $0["access"]?["selectionCount"] != nil }) {
      let picked: JSON = try await read("me/app-grants")
      for grant in picked["items"]?.array ?? [] {
        guard let id = grant["id"]?.string else { continue }
        selections[id] = grant["sources"]?.array?.compactMap { $0["recordId"]?.string } ?? []
      }
    }
    return HomeCore.doors(of: known, selections: selections)
  }

  public func versions(of record: Record) async throws -> Int {
    let data = try await send("records/\(record.id)/history?offset=0", "GET", record.zoneId, nil)
    return (try? JSONDecoder().decode(JSON.self, from: data))?["items"]?.array?.count ?? 0
  }

  // MARK: Files

  public func file(_ hash: String, zone: String) async throws -> Data {
    let data = try await send("assets/" + hash, "GET", zone, nil)
    guard sha256(data) == hash else { throw DataFailure.invalid }
    return data
  }
  public func thumbnail(_ hash: String, zone: String) async throws -> Data {
    try await send("assets/\(hash)/thumbnail", "GET", zone, nil)
  }
  public func keep(thumbnail: Data, of hash: String, zone: String) async throws {
    _ = try await send("assets/\(hash)/thumbnail", "PUT", zone, thumbnail)
  }

  // MARK: The bin

  private func all(_ page: (Page.Cursor?) async throws -> Page) async throws -> [Record] {
    var records: [Record] = []
    var after: Page.Cursor?
    repeat {
      let next = try await page(after)
      records += next.items.map(\.record)
      after = next.next
    } while after != nil
    return records
  }

  /// Moves a thing to the bin. With `isWhole` it stands for its zone, and everything inside goes
  /// along. Payments that are settled can't be deleted and stay behind unseen.
  public func delete(_ record: Record, isWhole: Bool) async throws {
    var records = [record]
    if isWhole {
      var query = Query(view: .entries)
      query.within = [.init(zoneId: record.zoneId)]
      query.limit = 100
      records = try await all { after in
        query.after = after
        return try await self.records(query)
      }
    }
    try await set(
      deleted: true, inOrder(records.filter { $0.type != relation }, header: record.id), record)
  }

  public func restore(_ record: Record) async throws {
    // The server knows what went along with a trip. A single thing is looked up for its last change.
    var records = try await all { try await bin(zoneId: record.zoneId, after: $0) }
    if records.isEmpty {
      records = try await all { try await bin(after: $0) }.filter { $0.id == record.id }
    }
    guard !records.isEmpty else { throw DataFailure.refused(status: 404, code: "not_in_bin") }
    try await set(deleted: false, inOrder(records, header: record.id).reversed(), record)
  }

  private struct Change: Encodable {
    let op = uuid7()
    let id: String
    let deleted: Bool
    let expected: String
  }
  private func push(_ changes: [Change], _ zone: String) async throws {
    let body = try JSONEncoder().encode(["operations": changes])
    _ = try await send("sync", "POST", zone, body)
  }
  private func set(deleted: Bool, _ records: some Collection<Record>, _ header: Record) async throws
  {
    var rest = records.map { Change(id: $0.id, deleted: deleted, expected: $0.updatedAt) }[...]
    while !rest.isEmpty {
      let batch = Array(rest.prefix(10))
      rest = rest.dropFirst(10)
      do {
        try await push(batch, header.zoneId)
      } catch DataFailure.refused(let status, _) where status < 500 && status != 429 {
        // One by one then. The ones that are done answer the same again.
        for change in batch {
          do { try await push([change], header.zoneId) } catch DataFailure.refused(
            let status, let code)
            where status < 500 && status != 429
          {
            if change.id == header.id { throw DataFailure.refused(status: status, code: code) }
          }
        }
      }
    }
  }

  /// Erases one thing in the bin with its earlier versions and its file. Nothing brings it back.
  public func erase(_ record: Record) async throws {
    struct Answer: Decodable { let done: Bool }
    var isDone = false
    while !isDone {
      let answer: Answer = try await read(
        "me/data/erase", ["zoneId": record.zoneId, "id": record.id])
      isDone = answer.done
    }
  }
  public func emptyBin() async throws {
    for record in try await all({ try await bin(after: $0) }) { try await erase(record) }
  }

  // MARK: Access

  public func end(_ reader: Reader, zone: String) async throws {
    switch (reader.via, reader.sort) {
    case (.member, _): _ = try await send("zones/\(zone)/members/\(reader.id)", "DELETE", nil, nil)
    case (.link, _): _ = try await send("zones/\(zone)/invites/\(reader.id)", "DELETE", nil, nil)
    case (.guest, _): _ = try await send("shares/\(reader.id)/grants/\(zone)", "DELETE", nil, nil)
    case (nil, .token): _ = try await send("me/tokens/\(reader.id)", "DELETE", nil, nil)
    default:
      _ = try await send(
        "me/authorizations/revoke", "POST", nil, JSONEncoder().encode(["appId": reader.id]))
    }
  }
}

/// Payments go before the people in them. What stands for the whole goes last, so an interruption
/// leaves something to delete again.
func inOrder(_ records: [Record], header: String) -> [Record] {
  func rank(_ record: Record) -> Int {
    if record.id == header { return 3 }
    return record.type == "tupa.participant" ? 2 : record.type == "tupa.purchase" ? 0 : 1
  }
  return (0...3).flatMap { step in records.filter { rank($0) == step } }
}
