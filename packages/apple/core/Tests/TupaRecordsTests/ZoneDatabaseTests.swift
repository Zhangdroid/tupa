import Foundation
import Testing
@testable import TupaRecords

private struct Disk {
  let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
  let ticket = Data("ticket".utf8)
  var source: Data {
    Data(zoneFixture.replacingOccurrences(of: String(repeating: "a", count: 64), with: sha256(ticket)).utf8)
  }
  var active: URL { folder.appending(path: "trip.json") }
  var attachment: URL { folder.appending(path: "files/trip/" + sha256(ticket)) }
  func open() throws -> ZoneFiles { try ZoneFiles(folder: folder, profile: "me/tupa.trip") }

  func seed() throws {
    try FileManager.default.createDirectory(at: attachment.deletingLastPathComponent(), withIntermediateDirectories: true)
    try ticket.write(to: attachment)
    try source.write(to: active)
  }
}

@Test func importsOnceAndPreservesTheWholeQueueOnFailure() throws {
  let disk = Disk()
  defer { try? FileManager.default.removeItem(at: disk.folder) }
  try disk.seed()
  let files = try disk.open()
  let original = try #require(files.load()["trip"])
  #expect(original.cursor == 51 && original.base["ticket"]?.deleted == true)
  #expect(original.queue.map(\.op) == ["one", "two"])
  #expect(!FileManager.default.fileExists(atPath: disk.active.path))
  let archived = disk.folder.appending(path: "legacy-v1/trip.json")
  #expect(try Data(contentsOf: archived) == disk.source)
  let stale = try disk.open()
  var changed = original
  changed.paused = ["ticket"]
  var more = original.queue[0]
  more.op = "three"
  more.expected = original.clock
  changed.queue.append(more)
  try files.save(changed, id: "trip", changed: [:])
  // Observing a newer snapshot must not renew an old writer's generation.
  #expect(try stale.load()["trip"]?.queue == changed.queue)
  #expect(throws: (any Error).self) { try stale.save(original, id: "trip") }
  var broken = original
  broken.queue.append(original.queue[0])
  #expect(throws: (any Error).self) { try files.save(broken, id: "trip") }
  #expect(throws: (any Error).self) { try ZoneFiles(folder: disk.folder, profile: "other/tupa.trip") }
  // Termination just after committing the migration, before the legacy file moved.
  try FileManager.default.moveItem(at: archived, to: disk.active)
  let after = try #require(disk.open().load()["trip"])
  #expect(after.paused == ["ticket"] && after.queue.map(\.op) == ["one", "two", "three"])
  #expect(after.queue.last?.expected == original.clock && after.base == original.base)
  #expect(try Data(contentsOf: disk.attachment) == disk.ticket)
  try FileManager.default.removeItem(at: disk.folder.appending(path: "records.sqlite"))
  #expect(throws: (any Error).self) { try disk.open() }
  #expect(try Data(contentsOf: archived) == disk.source)
}

@Test func importsHeldWorkWithoutTheOldRoleOrBase() throws {
  let disk = Disk()
  defer { try? FileManager.default.removeItem(at: disk.folder) }
  try disk.seed()
  try FileManager.default.moveItem(at: disk.active, to: disk.folder.appending(path: "trip.held"))
  let files = try disk.open()
  #expect(try files.load().isEmpty)
  #expect(files.isHeld("trip"))
  #expect(throws: (any Error).self) { try files.save(Zone(), id: "trip") }
  let viewer = JoinedZone(role: .view, owner: "New")
  let resumed = try files.resume("trip", as: viewer)
  let next = try #require(resumed)
  #expect(next.queue.map(\.op) == ["one", "two"])
  #expect(next.cursor == 0 && next.base.isEmpty && next.joined == viewer)
  #expect(try disk.open().load()["trip"]?.joined == viewer)
  #expect(try Data(contentsOf: disk.attachment) == disk.ticket)
}

@Test func retriesImportOnlyAfterRepairingFilesAndOperations() throws {
  let disk = Disk()
  defer { try? FileManager.default.removeItem(at: disk.folder) }
  try disk.seed()
  try Data("bad".utf8).write(to: disk.attachment)
  #expect(throws: (any Error).self) { try disk.open() }
  try disk.ticket.write(to: disk.attachment)
  let duplicate = String(decoding: disk.source, as: UTF8.self)
    .replacingOccurrences(of: #""op":"two""#, with: #""op":"one""#)
  try Data(duplicate.utf8).write(to: disk.active)
  #expect(throws: (any Error).self) { try disk.open() }
  #expect(!FileManager.default.fileExists(atPath: disk.folder.appending(path: "legacy-v1").path))
  try disk.source.write(to: disk.active)
  #expect(try disk.open().load()["trip"]?.cursor == 51)
}

@Test func finishesInterruptedRevocationBeforeLoadingAnyRecords() throws {
  let disk = Disk()
  defer { try? FileManager.default.removeItem(at: disk.folder) }
  try disk.seed()
  let files = try disk.open()
  let original = try #require(files.load()["trip"])
  try files.save(Zone(), id: "other")
  let ready = disk.folder.appending(path: "legacy-v1/ready")
  let marker = disk.folder.appending(path: "legacy-v1/trip.revoking")
  // Termination after recording the intent but before the SQLite commit.
  try FileManager.default.moveItem(at: ready, to: marker)
  #expect(throws: (any Error).self) { try files.save(original, id: "trip") }
  #expect(try Set(files.load().keys) == ["other"])
  let reopened = try disk.open()
  #expect(try Set(reopened.load().keys) == ["other"] && reopened.isHeld("trip"))
  #expect(try Set(files.load().keys) == ["other"])
  #expect(FileManager.default.fileExists(atPath: ready.path))
  #expect(throws: (any Error).self) { try files.save(original, id: "trip") }
  let viewer = JoinedZone(role: .view, owner: "New")
  let value = try reopened.resume("trip", as: viewer)
  let resumed = try #require(value)
  #expect(resumed.base.isEmpty && resumed.cursor == 0 && resumed.joined == viewer)
  #expect(resumed.queue == original.queue && resumed.uploads == original.uploads)
  #expect(try Data(contentsOf: disk.attachment) == disk.ticket)
}

@Test func neverReimportsEditsFromADowngradedClient() throws {
  let disk = Disk()
  defer { try? FileManager.default.removeItem(at: disk.folder) }
  try disk.seed()
  _ = try disk.open()
  let restored = Data(String(decoding: disk.source, as: UTF8.self)
    .replacingOccurrences(of: "Gate 2", with: "Gate 3").utf8)
  try restored.write(to: disk.active)
  let reopened = try disk.open()
  #expect(try reopened.load().isEmpty && reopened.conflicts.contains("trip"))
  #expect(throws: (any Error).self) { try reopened.save(Zone(), id: "trip") }
  #expect(try Data(contentsOf: disk.active) == restored)
}

@Test func appendsAndRetiresOnlyTheIntendedOperations() throws {
  let disk = Disk()
  defer { try? FileManager.default.removeItem(at: disk.folder) }
  try disk.seed()
  let files = try disk.open()
  let original = try #require(files.load()["trip"])
  var paused = original
  paused.paused = ["ticket"]
  try files.save(paused, id: "trip", changed: [:], previous: original)
  var appended = paused
  for var edit in paused.queue {
    edit.op += "-next"
    appended.queue.append(edit)
  }
  try files.save(appended, id: "trip", changed: [:], previous: paused)
  var broken = appended
  broken.queue.append(original.queue[0])
  broken.paused = nil
  #expect(throws: (any Error).self) {
    try files.save(broken, id: "trip", changed: [:], previous: appended)
  }
  let copy = try #require(disk.open().load()["trip"])
  #expect(copy.queue == appended.queue && copy.paused == ["ticket"])
  var remaining = appended
  remaining.queue = Array(appended.queue[1...2])
  try files.save(remaining, id: "trip", changed: [:], previous: appended)
  let after = try #require(disk.open().load()["trip"])
  #expect(after.queue == remaining.queue && after.uploads == original.uploads)
  var done = remaining
  done.queue = []
  done.uploads = []
  done.paused = nil
  try files.save(done, id: "trip", changed: [:], previous: remaining)
  let final = try #require(disk.open().load()["trip"])
  #expect(final.queue.isEmpty && (final.uploads ?? []).isEmpty && final.paused == nil)
}
