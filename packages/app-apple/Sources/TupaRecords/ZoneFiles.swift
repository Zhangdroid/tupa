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

  /// Move the durable queue out of the startup scan before clearing any cache.
  /// A crash at any later step leaves the work hidden and recoverable.
  func lock(_ id: String, zone: Zone) throws {
    let manager = FileManager.default
    let held = folder.appending(path: id + ".held")
    try manager.moveItem(at: folder.appending(path: id + ".json"), to: held)
    let keep = Set(zone.uploads ?? [])
    if zone.queue.isEmpty && keep.isEmpty {
      try? manager.removeItem(at: held)
    } else {
      let pending = Zone(queue: zone.queue, clock: zone.clock, uploads: zone.uploads)
      try? JSONEncoder().encode(pending).write(to: held, options: .atomic)
    }
    for file in (try? manager.contentsOfDirectory(at: place(id), includingPropertiesForKeys: nil)) ?? []
      where !keep.contains(file.lastPathComponent)
    {
      try? manager.removeItem(at: file)
    }
  }

  func isHeld(_ id: String) -> Bool {
    FileManager.default.fileExists(atPath: folder.appending(path: id + ".held").path)
  }

  /// Use only after a fresh membership listing. Never reuse an old role or cached base.
  func resume(_ id: String, as access: JoinedZone) throws -> Zone? {
    let held = folder.appending(path: id + ".held")
    guard FileManager.default.fileExists(atPath: held.path) else { return nil }
    let saved = try JSONDecoder().decode(Zone.self, from: Data(contentsOf: held))
    let next = Zone(queue: saved.queue, clock: saved.clock, joined: access, uploads: saved.uploads)
    try JSONEncoder().encode(next).write(to: held, options: .atomic)
    try FileManager.default.moveItem(at: held, to: folder.appending(path: id + ".json"))
    return next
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
