import Foundation

/// What an assistant may read outside the apps, in the words of a person. The same groups as on the
/// page where someone lets it in, see `src/connect-topics.ts`.
public enum Topic: String, CaseIterable, Sendable {
  case plans, tasks, notes, people, media, messages, fitness
  public var types: [String] {
    switch self {
    case .plans: ["trip", "booking", "event", "place", "location"]
    case .tasks: ["task", "reminder"]
    case .notes: ["note", "document", "bookmark", "book"]
    case .people: ["person", "organization", "contact"]
    case .media: ["photo", "video", "audio"]
    case .messages: ["email", "conversation", "message"]
    case .fitness: ["workout", "exercise"]
    }
  }
}

/// ChatGPT, Claude or another assistant that someone let in, with all that it can open.
public struct Assistant: Hashable, Sendable, Identifiable {
  /// The name of an app, or a group of single records.
  public enum Place: Hashable, Sendable {
    case trips
    case topic(Topic)
  }
  public var id: String
  public var name: String
  /// Where its answers go.
  public var host: String
  public var can: [Place: Reader.Can] = [:]
  public var until: Date?
  /// To end all of it with `DataServer.end`.
  public var reader: Reader { Reader(id: id, sort: .app, name: name, can: .view) }
}

extension Overview {
  /// Everyone from outside that came in through the page for assistants.
  public var assistants: [Assistant] {
    var found: [Assistant] = []
    for door in doors {
      guard let host = door.host else { continue }
      let reader = door.reader
      let at =
        found.firstIndex { $0.id == reader.id }
        ?? {
          found.append(
            Assistant(id: reader.id, name: reader.name ?? host, host: host, until: reader.until))
          return found.count - 1
        }()
      var places: [Assistant.Place] = []
      if door.header == "tupa.trip" { places.append(.trips) }
      for topic in Topic.allCases
      where topic.types.contains(where: { door.types?.contains("tupa." + $0) == true }) {
        places.append(.topic(topic))
      }
      for place in places where reader.can.rawValue >= found[at].can[place]?.rawValue ?? 0 {
        found[at].can[place] = reader.can
      }
    }
    return found
  }

  /// How many things are behind such a place, whether or not an assistant can open them.
  public func count(_ place: Assistant.Place) -> Int {
    switch place {
    case .trips: zones.count { $0.header?.type == "tupa.trip" }
    case .topic(let topic):
      zones.filter(\.personal).flatMap(\.types).reduce(0) { sum, one in
        topic.types.contains { "tupa." + $0 == one.type } ? sum + one.count : sum
      }
    }
  }
}
