import Foundation

/// One file for each zone, in a folder for each person and server.
struct ZoneFiles: Sendable {
  let folder: URL
  let device: String
  let conflicts: Set<String>

  init(folder: URL) throws {
    self.folder = folder
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let names = Set(try FileManager.default.contentsOfDirectory(atPath: folder.path))
    conflicts = Set(names.compactMap { name -> String? in
      guard name.hasSuffix(".held") else { return nil }
      let id = String(name.dropLast(5))
      return names.contains(id + ".json") ? id : nil
    })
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
      let id = file.deletingPathExtension().lastPathComponent
      if conflicts.contains(id) { continue }
      zones[id] = try JSONDecoder().decode(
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
      let pending = Zone(queue: zone.queue, clock: zone.clock, uploads: zone.uploads, paused: zone.paused)
      try? JSONEncoder().encode(pending).write(to: held, options: .atomic)
    }
    for file in (try? manager.contentsOfDirectory(at: place(id), includingPropertiesForKeys: nil)) ?? []
      where !keep.contains(file.lastPathComponent)
    {
      try? manager.removeItem(at: file)
    }
    try? manager.removeItem(at: smallPlace(id))
  }

  /// A borrowed header has no edits of its own. Never clear a separate active or held queue.
  func forgetBorrowed(_ id: String) {
    let manager = FileManager.default
    guard UUID(uuidString: id) != nil, !isHeld(id),
      !manager.fileExists(atPath: folder.appending(path: id + ".json").path)
    else { return }
    try? manager.removeItem(at: place(id))
    try? manager.removeItem(at: smallPlace(id))
  }

  func isHeld(_ id: String) -> Bool {
    FileManager.default.fileExists(atPath: folder.appending(path: id + ".held").path)
  }

  /// Use only after a fresh membership listing. Never reuse an old role or cached base.
  func resume(_ id: String, as access: JoinedZone) throws -> Zone? {
    let held = folder.appending(path: id + ".held")
    guard FileManager.default.fileExists(atPath: held.path) else { return nil }
    guard !FileManager.default.fileExists(atPath: folder.appending(path: id + ".json").path)
    else { throw ServerFailure.invalid }
    let saved = try JSONDecoder().decode(Zone.self, from: Data(contentsOf: held))
    let next = Zone(queue: saved.queue, clock: saved.clock, joined: access, uploads: saved.uploads, paused: saved.paused)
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

  /// Away from the screen, because a photo can be large. Nil when what lies there is damaged.
  @concurrent func read(_ hash: String, zone: String) async -> Data? {
    guard let known = file(hash, zone: zone), sha256(known) == hash else { return nil }
    return known
  }
  /// Keeps what came from the server if it is what was asked for. `room` is for how many bytes. Years
  /// of photos would fill the device, so there the oldest ones make way.
  @concurrent func take(
    _ data: Data, as hash: String, zone: String, room: Int?,
    canKeep: @MainActor @Sendable () -> Bool = { true },
    canEvict: @MainActor @Sendable (String) -> Bool
  ) async -> Bool {
    guard sha256(data) == hash else { return false }
    await cache(data, at: place(zone).appending(path: hash), canKeep: canKeep)
    if let room { await makeWay(in: place(zone), room: room, canEvict: canEvict) }
    return true
  }
  private func smallPlace(_ zone: String) -> URL {
    folder.appending(path: "small/" + zone, directoryHint: .isDirectory)
  }
  @concurrent func small(_ hash: String, zone: String) async -> Data? {
    try? Data(contentsOf: smallPlace(zone).appending(path: hash))
  }
  @concurrent func keep(
    small data: Data, of hash: String, zone: String, canKeep: @MainActor @Sendable () -> Bool
  ) async {
    await cache(data, at: smallPlace(zone).appending(path: hash), canKeep: canKeep)
  }

  /// Write large files off the main actor. Serialize only publication with lock(), so a
  /// download cannot recreate a revoked file after the zone was cleared.
  private func cache(
    _ data: Data, at destination: URL, canKeep: @MainActor @Sendable () -> Bool
  ) async {
    let manager = FileManager.default
    guard let temporary = try? manager.url(
      for: .itemReplacementDirectory, in: .userDomainMask, appropriateFor: folder, create: true)
    else { return }
    defer { try? manager.removeItem(at: temporary) }
    let staged = temporary.appending(path: "download")
    do {
      try data.write(to: staged)
      try manager.createDirectory(at: destination.deletingLastPathComponent(), withIntermediateDirectories: true)
      await MainActor.run {
        guard canKeep() else { return }
        _ = rename(staged.path, destination.path)
      }
    } catch {
      // A full cache must not prevent reading verified bytes from the server.
    }
  }
  private func makeWay(
    in place: URL, room: Int, canEvict: @MainActor @Sendable (String) -> Bool
  ) async {
    let keys: Set<URLResourceKey> = [.fileSizeKey, .contentModificationDateKey]
    let kept = (try? FileManager.default.contentsOfDirectory(
      at: place, includingPropertiesForKeys: Array(keys))) ?? []
    let known = kept.compactMap { file -> (file: URL, size: Int, at: Date)? in
      guard let facts = try? file.resourceValues(forKeys: keys) else { return nil }
      return (file, facts.fileSize ?? 0, facts.contentModificationDate ?? .distantPast)
    }.sorted { $0.at < $1.at }
    var over = known.reduce(0) { $0 + $1.size } - room
    // The newest one stays, however large it is.
    for (file, size, _) in known.dropLast() where over > 0 {
      // Reads and sorting run off the main actor. Serialize the final check and unlink
      // with shelve(), which can turn a cached hash into a pending source during a read.
      let removed = await MainActor.run {
        guard canEvict(file.lastPathComponent) else { return false }
        return (try? FileManager.default.removeItem(at: file)) != nil
      }
      if removed { over -= size }
    }
  }

  /// Headers of another app. The name has no ending, so it is not taken for a zone.
  private var othersFile: URL { folder.appending(path: "others") }
  func others() -> [Record] {
    (try? JSONDecoder().decode([Record].self, from: Data(contentsOf: othersFile))) ?? []
  }
  func save(others: [Record]) throws {
    try JSONEncoder().encode(others).write(to: othersFile, options: .atomic)
  }

  func save(_ zone: Zone, id: String) throws {
    guard !isHeld(id) else { throw ServerFailure.invalid }
    try JSONEncoder().encode(zone).write(
      to: folder.appending(path: id + ".json"), options: .atomic)
  }
}
