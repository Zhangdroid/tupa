import Foundation
import TupaRecords

/// A ticket or a booking that belongs to a plan. The same as `src/core/papers.ts`.
public struct Paper: Hashable, Sendable, Identifiable {
  public let id: String
  public let plan: String
  public let title: String
  public let mime: String
  public let assetId: String
  public var isPicture: Bool { mime.hasPrefix("image/") }

  /// The largest file that one request carries.
  public static let bytes = 32 * 1024 * 1024

  init?(_ record: Record) {
    guard record.type == "tupa.file", let plan = record.payload["planId"]?.string,
      let assetId = record.payload["assetId"]?.string
    else { return nil }
    (id, self.plan, self.assetId) = (record.id, plan, assetId)
    title = record.payload["title"]?.string ?? ""
    mime = record.payload["mime"]?.string ?? ""
  }
}

/// A file that someone chose, before it is kept.
public struct PickedPaper: Sendable {
  public let name: String
  public let mime: String
  public let file: Data
  public init(name: String, mime: String, file: Data) {
    (self.name, self.mime, self.file) = (name, mime, file)
  }
}

extension TripPlan {
  public func papers(of plan: String) -> [Paper] { papers.filter { $0.plan == plan } }
}

extension RecordStore {
  /// Keeps tickets with a plan. Each is an ordinary file, so the main app shows them too. Returns how
  /// to take them out again.
  public func addPapers(_ files: [PickedPaper], to plan: String, in trip: Trip) throws
    -> @MainActor () throws -> Void
  {
    let added = try write(
      trip.zoneId,
      files.map { file in
        // "Boarding pass.pdf" is a boarding pass. The picture beside it says what kind of file it is.
        let bare = (file.name as NSString).deletingPathExtension
          .trimmingCharacters(in: .whitespaces)
        let payload: Payload = [
          "title": .string(bare.isEmpty ? file.name : bare), "mime": .string(file.mime),
          "planId": .string(plan),
        ]
        return .create(type: "tupa.file", payload, file: file.file)
      })
    return { try self.write(trip.zoneId, added.map { .remove(id: $0) }) }
  }

  /// Takes out a plan, an idea or an expense. Its papers go and come back with it.
  public func remove(_ id: String, withPapersIn plan: TripPlan) throws
    -> @MainActor () throws -> Void
  {
    let (zone, ids) = (plan.zoneId, [id] + plan.papers(of: id).map(\.id))
    try write(zone, ids.map { .remove(id: $0) })
    return { try self.write(zone, ids.map { .restore(id: $0) }) }
  }

  /// A plan that becomes an idea, or the other way round, is another record. Its papers go along.
  func handOver(from before: String, to after: String, in trip: Trip) throws {
    let papers = records.filter { $0.zoneId == trip.zoneId }.compactMap(Paper.init)
      .filter { $0.plan == before }
    if papers.isEmpty { return }
    try write(trip.zoneId, papers.map { .update(id: $0.id, ["planId": .string(after)]) })
  }
}
