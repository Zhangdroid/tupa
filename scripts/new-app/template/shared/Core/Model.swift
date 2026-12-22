import Foundation
import TupaMessages
import TupaRecords
import TupaTime

/// The first record of the zone that holds everything of this app.
public let directory = "app.sample.list"
let itemType = "app.sample.item"

/// Which fields mean something to search and to an assistant. The web app reads the same file.
public func recordTypes() throws -> JSON {
  try JSONDecoder().decode(JSON.self, from: contents("types.json"))
}

public func messages(language: String) throws -> Messages {
  try Messages(language: language, app: resources.appending(path: "messages"))
}

private var resources: URL { Bundle.module.resourceURL ?? Bundle.module.bundleURL }
func contents(_ file: String) throws -> Data {
  try Data(contentsOf: resources.appending(path: file))
}

public struct Item: Identifiable, Hashable, Sendable {
  public let id: String
  let zoneId: String
  public let title: String
  public let day: Day
  public let notes: String
  let isSample: Bool

  /// A field that a newer version wrote differently reads as empty.
  init?(_ record: Record) {
    guard record.type == itemType else { return nil }
    let fields = record.payload
    (id, zoneId) = (record.id, record.zoneId)
    title = fields["title"]?.string ?? ""
    day = fields["day"]?.string ?? ""
    notes = fields["notes"]?.string ?? ""
    isSample = fields[sampleMark]?.bool ?? false
  }

  /// The newest day first.
  public static func all(in records: [Record]) -> [Item] {
    // Ids begin with the time they were made.
    records.compactMap(Item.init).sorted { ($0.day, $0.id) > ($1.day, $1.id) }
  }

  public static func byDay(_ items: [Item]) -> [(day: Day, items: [Item])] {
    Dictionary(grouping: items, by: \.day).sorted { $0.key > $1.key }
      .map { (day: $0.key, items: $0.value) }
  }
}
