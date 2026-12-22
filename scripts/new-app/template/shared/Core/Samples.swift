import Foundation
import TupaRecords
import TupaTime

/// Marks an example, so that it can be told from what the person made.
let sampleMark = "sample"

@MainActor extension RecordStore {
  /// Adds examples around today.
  public func addSamples(language: String) throws {
    struct Example: Decodable {
      let title: String
      /// Counts from today.
      let day: Int
      let notes: String?
    }
    let file = language.hasPrefix("zh") ? "samples.zh-Hans.json" : "samples.en.json"
    let examples = try JSONDecoder().decode([Example].self, from: contents(file))
    try write(
      homeZone(directory),
      examples.map {
        .create(
          type: itemType,
          [
            "title": .string($0.title), "day": .string(Day.today.adding($0.day)),
            "notes": .string($0.notes ?? ""), sampleMark: true,
          ])
      })
  }
}
