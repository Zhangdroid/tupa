import Foundation

/// One file for each zone, in a folder for each person and server.
struct ZoneFiles: Sendable {
  let folder: URL
  let device: String

  init(folder: URL) throws {
    self.folder = folder
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let name = folder.appending(path: "device")
    if let known = try? String(contentsOf: name, encoding: .utf8), !known.isEmpty {
      device = known
    } else {
      device = uuid7()
      try Data(device.utf8).write(to: name, options: .atomic)
    }
  }

  func load() throws -> [String: Zone] {
    var zones: [String: Zone] = [:]
    for file in try FileManager.default.contentsOfDirectory(
      at: folder, includingPropertiesForKeys: nil) where file.pathExtension == "json"
    {
      zones[file.deletingPathExtension().lastPathComponent] = try JSONDecoder().decode(
        Zone.self, from: Data(contentsOf: file))
    }
    return zones
  }

  func remove(_ id: String) {
    try? FileManager.default.removeItem(at: folder.appending(path: id + ".json"))
    try? FileManager.default.removeItem(at: place(id))
  }

  /// Files of records stay on the device once they were seen, so a photo is there offline.
  private func place(_ zone: String) -> URL {
    folder.appending(path: "files/" + zone, directoryHint: .isDirectory)
  }
  func file(_ hash: String, zone: String) -> Data? {
    try? Data(contentsOf: place(zone).appending(path: hash))
  }
  func keep(_ file: Data, as hash: String, zone: String) throws {
    try FileManager.default.createDirectory(at: place(zone), withIntermediateDirectories: true)
    try file.write(to: place(zone).appending(path: hash), options: .atomic)
  }

  func save(_ zone: Zone, id: String) throws {
    try JSONEncoder().encode(zone).write(
      to: folder.appending(path: id + ".json"), options: .atomic)
  }
}
