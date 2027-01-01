import Foundation
import TupaRecords
import TupaTime

private struct Samples: Decodable {
  struct Sample: Decodable {
    let title: String?
    /// How long ago it was last changed.
    let days: Double
    let star: Bool?
    /// `{{trip:now}}` is a record that is there already.
    let content: [String]
  }
  struct Journey: Decodable { let title, place, detail: String }
  let notes: [Sample]
  let trips: [Journey]
}

@MainActor extension RecordStore {
  /// Adds examples around today, with the two trips that they name.
  public func addSamples(language: String, now: Date = .now) throws {
    let file = language.hasPrefix("zh") ? "samples.zh-Hans.json" : "samples.en.json"
    let samples = try JSONDecoder().decode(Samples.self, from: contents(file))
    let looks = [(scene: "tower", start: -1, length: 7), (scene: "coast", start: 40, length: 5)]
    for (trip, look) in zip(samples.trips, looks) {
      let from = now.day(in: .current).adding(look.start)
      try createZone(
        "Trip",
        header: NewRecord(
          type: tripType,
          payload: [
            "title": .string(trip.title), "scene": .string(look.scene), "sample": true,
            "tripV1": [
              "startDay": .string(from), "endDay": .string(from.adding(look.length - 1)),
              "destinations": [["name": .string(trip.place), "detail": .string(trip.detail)]],
            ],
          ]))
    }
    let trips = records.compactMap(Trip.init).sorted { $0.from < $1.from }
    // The first one changed is written first, because later ones name earlier ones.
    for sample in samples.notes.sorted(by: { $0.days > $1.days }) {
      let library = Library(records)
      let lines = sample.content.compactMap { line -> String? in
        var isMissing = false
        let words = line.replacing(/\{\{(\w+):(.+?)\}\}/) { found in
          let (kind, name) = (String(found.1), String(found.2))
          let thing: Thing? =
            kind == "trip"
            ? (name == "now" ? trips.first : trips.dropFirst().first).flatMap { library.things[$0.id] }
            : library.things.values.first { $0.kind.rawValue == kind && $0.title == name }
          isMissing = isMissing || thing == nil
          return thing.map { Writer.link($0.title, $0.ref) } ?? ""
        }
        // Without the other apps a card has nothing to show, so its line goes.
        return isMissing ? nil : words
      }
      let content = lines.joined(separator: "\n").replacing(/\n{3,}/, with: "\n\n")
        .trimmingCharacters(in: .newlines)
      let when = now.addingTimeInterval(-sample.days * 86_400)
      var fields = payload(Draft(title: sample.title ?? "", content: content), when)
      fields["sample"] = true
      if sample.star == true { fields["star"] = true }
      try write(home!, [.create(type: noteType, fields)])
    }
  }
}
