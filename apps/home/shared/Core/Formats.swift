import Foundation
import TupaRecords

/// What a file can be.
public enum FileType: String, CaseIterable, Hashable, Sendable {
  case photo = "tupa.photo"
  case video = "tupa.video"
  case audio = "tupa.audio"
  case document = "tupa.document"
  case file = "tupa.file"
}

/// The formats that are known by name. The web app reads the same list.
struct Formats: Sendable {
  static let shared = Formats()
  private var endings: [String: String] = [:]
  private var types: [String: FileType] = [:]

  init() {
    let resources = Bundle.module.resourceURL ?? Bundle.module.bundleURL
    let data = try? Data(contentsOf: resources.appending(path: "formats.json"))
    let kinds = data.flatMap {
      try? JSONDecoder().decode([String: [String: String]].self, from: $0)
    }
    for (kind, own) in kinds ?? [:] {
      for (ending, mime) in own {
        endings[ending] = mime
        types[mime] = FileType(rawValue: "tupa." + kind)
      }
    }
  }

  func mime(ofName name: String) -> String? {
    name.split(separator: ".").last.flatMap { endings[$0.lowercased()] }
  }
  /// Nobody is asked for it, and what is unknown is a file like any other.
  func type(of mime: String?) -> FileType {
    guard let mime else { return .file }
    if let known = types[mime] { return known }
    if mime.hasPrefix("image/vnd.") { return .file }
    return switch mime.split(separator: "/").first {
    case "image": .photo
    case "video": .video
    case "audio": .audio
    case "text": .document
    default: .file
    }
  }
}

extension Record {
  /// Nothing for what is not a file of its own.
  public var fileType: FileType? {
    payload["assetId"]?.string == nil ? nil : FileType(rawValue: type)
  }
}

extension DataServer {
  /// Gives a file another kind. A record keeps its type for good, so a new one takes over all that it
  /// says, and the old one goes. Trying again after a failure goes on where it stopped.
  public func refile(_ record: Record, as type: FileType) async throws {
    let source = record.source
    var before: Record?
    if let source { before = try await find(source: source, type: type, zone: record.zoneId) }
    var change: Payload = ["op": .string(uuid7()), "patch": .object(record.payload)]
    if let before {
      change["id"] = .string(before.id)
      change["deleted"] = false
    } else {
      change["id"] = .string(uuid7())
      change["type"] = .string(type.rawValue)
      if let source { change["source"] = .string(source) }
    }
    try await create(change, zone: record.zoneId)
    try await delete(record, isWhole: false)
    // Everything is in the new one. If this fails, the old one waits in the bin.
    try? await erase(record)
  }
}
