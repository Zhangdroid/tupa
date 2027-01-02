import Foundation
import Testing

@testable import TupaRecords

/// Follows the server's protocol closely enough for two devices to meet.
private actor FakeServer: RecordServer {
  private var zones: [String: [Record]] = [:]
  private var failure: ServerFailure?
  private(set) var assets: [String: Data] = [:]
  /// Zones that belong to someone else.
  private var omitZone = false
  func omitReceiptZone() { omitZone = true }
  private var rejectPost = false
  func interruptAfterUpload() { rejectPost = true }
  func loseUploadedBytes() { assets = [:] }
  private var mark: String?
  func checkpoint(_ value: String?) { mark = value }
  private var directoryPages: [Record] = []
  func listing(_ pages: [Record]) { directoryPages = pages }
  private var omitRoles = false
  func hideRoles(_ hide: Bool) { omitRoles = hide }
  private var joined: [String: JoinedZone] = [:]
  private(set) var asked: [String] = []
  private var delayed: (@Sendable () async -> Void)?
  func delayNextFile(_ action: @escaping @Sendable () async -> Void) { delayed = action }
  func forget() { asked = [] }
  func fail(_ failure: ServerFailure?) { self.failure = failure }
  func join(_ zone: String, _ access: JoinedZone?) { joined[zone] = access }
  @discardableResult func take(_ zone: String) -> [Record] { zones.removeValue(forKey: zone)! }
  func returnZone(_ id: String, _ log: [Record]) { zones[id] = log }

  func send(_ path: String, method: String, zone: String?, body: Data?) async throws -> Data {
    asked.append(method + " " + path.prefix { $0 != "?" })
    if let failure { throw failure }
    let encoder = JSONEncoder()
    if path.hasPrefix("me/records") {
      if !directoryPages.isEmpty {
        let last = directoryPages.removeFirst()
        return try encoder.encode(JSON.object([
          "items": try JSON(encoding: [last]),
          "next": .string(last.zoneId + "." + last.id),
          "zones": try JSON(encoding: joined),
        ]))
      }
      let type = path.split(separator: "=")[1].prefix { $0 != "&" }
      let headers = zones.keys.sorted().compactMap { zones[$0]!.last { $0.type == type } }
      return try encoder.encode(
        JSON.object([
          "items": try JSON(encoding: headers),
          "zones": omitRoles ? .null : try JSON(encoding: joined),
          "latest": try JSON(encoding: zones.mapValues(\.count)),
          "checkpoints": try JSON(encoding: zones.compactMapValues { _ in mark }),
        ]))
    }
    if path.hasPrefix("zones/") {
      let id = String(path.dropFirst(6))
      zones[id] = zones[id] ?? []
      return try encoder.encode(["id": id])
    }
    let zone = zone!
    if path.hasPrefix("assets/") {
      let hash = String(path.dropFirst(7))
      if method == "PUT" { assets[hash] = body! }
      guard let file = assets[hash] else { throw ServerFailure.refused(status: 404) }
      if method == "GET", let delay = delayed {
        delayed = nil
        await delay()
      }
      return method == "PUT" ? Data() : file
    }
    guard let log = zones[zone] else { throw ServerFailure.refused(status: 404) }
    if method == "GET" {
      let cursor = Int(path.split(separator: "=")[1].prefix { $0.isNumber })!
      struct Entry: Encodable { let seq: Int, record: Record }
      struct Page: Encodable { let zoneId: String, cursor: Int, hasMore: Bool, items: [Entry], checkpoint: String? }
      let items = log.enumerated().map { Entry(seq: $0 + 1, record: $1) }.dropFirst(cursor)
        .prefix(3)
      let last = items.last?.seq ?? cursor
      return try encoder.encode(
        Page(zoneId: zone, cursor: last, hasMore: last < log.count, items: Array(items), checkpoint: mark))
    }
    if rejectPost {
      rejectPost = false
      throw ServerFailure.refused(status: 503)
    }
    struct Changes: Decodable { let operations: [Edit] }
    let sent = try JSONDecoder().decode(Changes.self, from: body!).operations
    var state = Zone()
    for record in log { state.base[record.id] = record }
    for change in sent {
      if let file = change.patch["assetId"]?.string, assets[file] == nil {
        throw ServerFailure.refused(status: 409)
      }
      state.queue = [change]
      let record = state.records(zone, account: "a")[change.id]!
      state.base[change.id] = record
      zones[zone]!.append(record)
    }
    if omitZone {
      omitZone = false
      return try encoder.encode(["items": JSON.array(sent.map { .object(["id": .string($0.id)]) })])
    }
    return try encoder.encode(["items": Array(zones[zone]!.suffix(sent.count))])
  }
}

@MainActor private struct Fixture {
  let server = FakeServer()
  let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
  func open(_ device: String = "phone") throws -> RecordStore {
    try RecordStore(
      folder: folder.appending(path: device), account: "a", directory: "tupa.trip", server: server)
  }
}
private func titles(_ store: RecordStore) async -> [String] {
  await store.records.compactMap { $0.payload["title"]?.string }.sorted()
}
private let header = NewRecord(type: "tupa.trip", payload: ["title": "Kyoto"])

@MainActor struct RecordStoreTests {
  @Test func editsInMemory() async throws {
    let store = RecordStore()
    let (zone, id) = try store.createZone(
      "Trip", header: header, more: [NewRecord(type: "tupa.participant", payload: ["name": "Lin"])])
    let task = try store.write(
      zone,
      [
        .create(type: "tupa.task", ["title": "Pack", "done": false]),
        .update(id: id, ["title": "Kyoto in spring"]),
      ])[0]
    #expect(await titles(store) == ["Kyoto in spring", "Pack"])
    try store.write(zone, [.remove(id: task)])
    #expect(await titles(store) == ["Kyoto in spring"])
    try store.write(zone, [.restore(id: task)])
    #expect(await titles(store).contains("Pack"))
  }

  @Test func keepsOneListForEachPerson() throws {
    let store = RecordStore()
    let first = try store.homeZone("app.reading.list")
    // Another device made one as well before they met.
    try store.createZone("Second", header: NewRecord(type: "app.reading.list", payload: [:]))
    #expect(try store.homeZone("app.reading.list") == first)
    #expect(try store.homeZone("app.notes.list") != first)
  }

  @Test func queuesTheVersionJustBeforeEachGuardedEdit() throws {
    for type in ["tupa.visit", "tupa.highlight", "tupa.purchase", "tupa.note", "app.books.quote"] {
      var zone = Zone()
      let payload: Payload = type.hasPrefix("app.") ? ["personalSelectionV1": .object([:])] : [:]
      _ = try zone.append([
        .create(type: type, payload, id: "one"), .remove(id: "one"), .restore(id: "one"),
      ], zoneId: "trip", account: "me", device: "phone")
      let edits = try JSONDecoder().decode(Zone.self, from: JSONEncoder().encode(zone)).queue
      #expect(edits[0].expected == nil)
      let pending = Array(edits.dropFirst())
      for edit in edits {
        #expect(!Zone.revisionConflict(pending, confirmed: edit.clock))
      }
      #expect(Zone.revisionConflict(pending, confirmed: "elsewhere") == (type != "tupa.note"))
      for i in 1...2 {
        #expect(edits[i].expected == (type == "tupa.note" ? nil : edits[i - 1].clock))
      }
    }
    for type in ["tupa.repayment", "tupa.repaymentReversal"] {
      var zone = Zone()
      #expect(throws: RecordError.immutable) {
        try zone.append([.create(type: type, [:], id: "one"), .remove(id: "one")],
          zoneId: "trip", account: "me", device: "phone")
      }
      #expect(zone.queue.isEmpty)
    }
  }

  @Test func appliesAllWritesOrNone() async throws {
    let store = RecordStore()
    let (zone, id) = try store.createZone("Trip", header: header)
    #expect(throws: RecordError.notFound) {
      try store.write(zone, [.update(id: id, ["title": "Nara"]), .remove(id: "missing")])
    }
    let large = Dictionary(uniqueKeysWithValues: (0...256).map { ("key\($0)", JSON.string("draft")) })
    for invalid in [
      Write.update(id: id, ["title": "B"], unset: ["title"]),
      .update(id: id, large), .update(id: id, [:], unset: (0...128).map { "key\($0)" }),
    ] {
      #expect(throws: RecordError.invalidPatch) {
        try store.write(zone, [.update(id: id, ["title": "Nara"]), invalid])
      }
    }
    #expect(await titles(store) == ["Kyoto"])
  }

  @Test func opensOnlyTheDirectoryAndReadsOneZoneWithItsPendingEdits() async throws {
    let fixture = Fixture()
    defer { try? FileManager.default.removeItem(at: fixture.folder) }
    let first = try fixture.open()
    let (trip, headerID) = try first.createZone("Trip", header: header,
      more: [NewRecord(type: "tupa.participant", payload: ["name": "Lin"])])
    let (other, _) = try first.createZone("Other", header: header)
    let ids = try first.write(trip, [
      .create(type: "tupa.task", ["title": "Pack"]),
      .create(type: "tupa.note", ["title": "Ticket"]),
    ])
    await first.sync()
    #expect(first.pending == 0)
    let folder = fixture.folder.appending(path: "phone")
    let disk = try ZoneFiles(folder: folder, profile: "a/tupa.trip")
    let initial = try disk.load(directory: "tupa.trip")
    let compact = try #require(initial[trip])
    #expect(compact.base.count == 2 && compact.base[headerID] != nil)

    let second = try fixture.open()
    #expect(second.directoryRecords.count == 3)
    #expect(second.records(in: trip).count == 4 && second.records(in: other).count == 1)
    try second.write(trip, [.update(id: ids[0], ["title": "Done"])])
    let review = try #require(second.pendingRecords(trip).first)
    let restarted = try fixture.open()
    #expect(restarted.pending == 1 && restarted.directoryRecords.count == 3)
    #expect(restarted.pendingRecords(trip).first?.operations == review.operations)
    #expect(restarted.records(in: trip).contains { $0.id == ids[0] && $0.payload["title"]?.string == "Done" })
    let loaded = try disk.load(directory: "tupa.trip")
    let pending = try #require(loaded[trip])
    #expect(pending.base[ids[0]] != nil && pending.base[ids[1]] == nil)
    try restarted.write(trip, [.remove(id: ids[1])])
    #expect(second.records(in: trip).isEmpty)
    await restarted.sync()
    let final = try fixture.open()
    #expect(final.pending == 0 && final.records(in: trip).count == 3 && final.records.count == 4)
    #expect(final.records.contains { $0.id == ids[0] && $0.payload["title"]?.string == "Done" })
  }

  @Test func asksOnceWhenNothingIsNew() async throws {
    let fixture = Fixture()
    let phone = try fixture.open()
    let laptop = try fixture.open("laptop")
    let (kyoto, _) = try phone.createZone("Kyoto", header: header)
    try phone.createZone("Nara", header: header)
    await phone.sync()
    await laptop.sync()
    await fixture.server.forget()
    await phone.sync()
    #expect(await fixture.server.asked == ["GET me/records"])

    try laptop.write(kyoto, [.create(type: "tupa.task", ["title": "Pack"])])
    await laptop.sync()
    await fixture.server.forget()
    await phone.sync()
    // Only the zone with news.
    #expect(await fixture.server.asked == ["GET me/records", "GET sync"])
    #expect(await titles(phone).contains("Pack"))
  }

  @Test func temporaryFailuresKeepEditsUntilRecovery() async throws {
    let fixture = Fixture()
    let phone = try fixture.open()
    try phone.createZone("Trip", header: header)
    for status in [408, 429, 503, 403, 409] {
      await fixture.server.fail(.refused(status: status))
      await phone.sync()
      let expected: SyncState = [403, 409].contains(status) ? .blocked : .offline
      #expect(phone.state == expected)
      #expect(phone.display.showsNotice && !phone.display.allowsEmpty)
      #expect(phone.display.offersRetry == (expected == .offline))
      #expect(phone.pending == 1 && phone.lastSync == nil)
    }
    await fixture.server.fail(nil)
    await phone.sync()
    #expect(phone.state == .synced && phone.pending == 0)
  }

  @Test func keepsOfflineEditsAndDeliversThem() async throws {
    let fixture = Fixture()
    let phone = try fixture.open()
    let laptop = try fixture.open("laptop")
    await fixture.server.fail(.unreachable)
    let (zone, id) = try phone.createZone("Trip", header: header)
    await phone.sync()
    #expect(phone.state == .offline && phone.pending == 1)

    // A restart keeps the edit.
    let reopened = try fixture.open()
    #expect(await titles(reopened) == ["Kyoto"])
    await fixture.server.fail(nil)
    await reopened.sync()
    #expect(reopened.state == .synced && reopened.pending == 0)
    await laptop.sync()
    #expect(await titles(laptop) == ["Kyoto"])

    // Two devices change different fields of one record.
    try laptop.write(zone, [.update(id: id, ["title": "Nara"])])
    try reopened.write(zone, [.update(id: id, ["scene": "tower"])])
    try reopened.write(zone, (1...12).map { .create(type: "tupa.task", ["title": .string("t\($0)")]) })
    for store in [laptop, reopened, laptop] { await store.sync() }
    for store in [laptop, reopened] {
      let trip = store.records.first { $0.id == id }
      #expect(trip?.payload["title"] == "Nara" && trip?.payload["scene"] == "tower")
      #expect(store.records.count == 13)
    }
  }

  #if canImport(SQLite3)
    @Test func remembersOnlyCompletedSyncs() async throws {
      let fixture = Fixture()
      let phone = try fixture.open()
      #expect(phone.lastSync == nil)
      await phone.sync()
      let saved = try #require(phone.lastSync)
      try phone.createZone("Trip", header: header)
      await fixture.server.fail(.signedOut)
      await phone.sync()
      let again = try fixture.open()
      #expect(again.lastSync == saved && again.pending == 1)
      #expect(try fixture.open("other-server").lastSync == nil)
      let folder = fixture.folder.appending(path: "phone")
      #expect(SyncHistory(folder: folder, profile: "other/tupa.trip").read() == nil)
      #expect(SyncHistory(folder: folder, profile: "a/tupa.note").read() == nil)
    }
  #endif

  @Test func pendingEditsKeepTheWriterOfTheNewestRevision() throws {
    var zone = try JSONDecoder().decode(Zone.self, from: Data(zoneFixture.utf8))
    zone.base["ticket"]?.updatedAt = "1700000000000-000003-phone"
    zone.base["ticket"]?.updatedBy = "other"
    let pending = try #require(zone.records("trip", account: "local")["ticket"])
    #expect(pending.deleted && pending.updatedBy == "other")
    #expect(pending.updatedAt == zone.base["ticket"]?.updatedAt)
    _ = try zone.append([.restore(id: "ticket")], zoneId: "trip", account: "local", device: "phone")
    let next = try #require(zone.records("trip", account: "local")["ticket"])
    #expect(!next.deleted && next.updatedBy == "local" && next.updatedAt == zone.clock)
  }

  @Test func reviewsSupersededFieldsAcrossChunks() async throws {
    let fixture = Fixture()
    let phone = try fixture.open()
    let (zone, id) = try phone.createZone("Trip", header: header)
    await phone.sync()
    let patch = Dictionary(uniqueKeysWithValues: (0..<31).map { ("key\($0)", JSON.string("draft")) })
    try phone.write(zone, [.update(id: id, patch, unset: ["title"]), .remove(id: id)])
    let original = try #require(phone.pendingRecords(zone).first)
    try phone.recover(.pause, original, in: zone)
    var log = await fixture.server.take(zone)
    var other = try #require(log.last)
    let files = try ZoneFiles(folder: fixture.folder.appending(path: "phone"), profile: "a/tupa.trip")
    other.updatedAt = Zone.tick(try #require(files.load()[zone]).clock, uuid7())
    for key in ["p:title", "p:key0", "p:key30", "deleted"] { other.clocks[key] = other.updatedAt }
    log.append(other)
    await fixture.server.returnZone(zone, log)
    await phone.sync()
    let again = try fixture.open()
    let review = try #require(again.pendingRecords(zone).first)
    #expect(review.supersededFields == 3 && review.deletionSuperseded)
    #expect(review.operations == original.operations && review.paused)
    try again.write(zone, [.restore(id: id), .update(id: id, ["key0": "new"])])
    let updated = try #require(again.pendingRecords(zone).first)
    #expect(updated.supersededFields == 2 && !updated.deletionSuperseded)
  }

  @Test func syncRequiresZoneOnEveryReceipt() async throws {
    let fixture = Fixture()
    let phone = try fixture.open()
    let (zone, _) = try phone.createZone("Trip", header: header)
    let operations = try #require(phone.pendingRecords(zone).first?.operations)
    await fixture.server.omitReceiptZone()
    await phone.sync()
    #expect(phone.state == .blocked)
    let again = try fixture.open()
    #expect(again.pendingRecords(zone).first?.operations == operations)
    await again.sync()
    #expect(again.pending == 0)
  }

  @Test func aSecondStoreCanStopAnOlderUpload() async throws {
    let fixture = Fixture()
    let writer = try fixture.open()
    let (zone, _) = try writer.createZone("Trip", header: header)
    await writer.sync()
    try writer.write(zone, [.create(type: "tupa.file", ["title": "Private"], file: Data("pass".utf8))])
    let review = try #require(writer.pendingRecords(zone).first)
    let current = try fixture.open()
    try current.recover(.pause, review, in: zone)
    #expect(writer.pendingRecords(zone).isEmpty)
    await fixture.server.forget()
    await writer.sync()
    #expect(await fixture.server.asked.allSatisfy { $0.hasPrefix("GET ") })
    #expect(throws: RecordError.notFound) { try writer.recover(.export, review, in: zone) }
    #expect(try fixture.open().pendingRecords(zone).first?.paused == true)
    try current.recover(.retry, review, in: zone)
    await current.sync()
    #expect(current.pending == 0)
  }

  @Test func reviewsOneRecordAtATime() async throws {
    let fixture = Fixture()
    let store = try fixture.open()
    let (zone, id) = try store.createZone("Trip", header: header)
    await store.sync()
    try store.write(zone, [.update(id: id, ["title": "Private"])])
    let stale = try #require(store.pendingRecords(zone).first)
    try store.write(zone, [.update(id: id, ["title": "Later"])])
    #expect(throws: RecordError.notFound) { try store.recover(.export, stale, in: zone) }
    let review = try #require(store.pendingRecords(zone).first)
    try store.recover(.pause, review, in: zone)
    let copy = try fixture.open()
    try copy.write(zone, [.create(type: "tupa.task", ["title": "Pack"])])
    await copy.sync()
    #expect(copy.pending == 2 && copy.state == .blocked)
    #expect(copy.pendingRecords(zone).first?.paused == true)
    let data = try #require(try copy.recover(.export, review, in: zone))
    let text = String(decoding: data, as: UTF8.self)
    #expect(text.contains("Private") && text.contains("Later"))
    #expect(!text.contains("Kyoto") && !text.contains("Pack"))
    for op in review.operations { #expect(text.contains(op)) }
    try copy.recover(.retry, review, in: zone)
    await copy.sync()
    #expect(copy.pending == 0 && copy.state == .synced)
  }

  @Test func keepsARefusedEdit() async throws {
    let fixture = Fixture()
    let store = try fixture.open()
    let (zone, _) = try store.createZone("Trip", header: header)
    await store.sync()
    try store.write(zone, [.create(type: "tupa.task", ["title": "Pack"])])
    await fixture.server.fail(.refused(status: 409))
    await store.sync()
    #expect(store.state == .blocked && store.pending == 1)
    #expect(await titles(store) == ["Kyoto", "Pack"])
  }

  @Test func keepsTheFileOfARecord() async throws {
    let fixture = Fixture()
    let (phone, laptop) = (try fixture.open(), try fixture.open("laptop"))
    #expect(
      sha256(Data("abc".utf8))
        == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
    let photo = Data("a photo".utf8)
    let (zone, id) = try phone.createZone("Trip", header: header)
    try phone.write(zone, [.update(id: id, [:], unset: ["photo", "assetId"], file: photo)])
    let hash = try #require(phone.records.first?.payload["assetId"]?.string)
    // It is there before the server has it, and after a restart.
    #expect(await phone.file(hash, in: zone) == photo)
    #expect(await (try fixture.open()).file(hash, in: zone) == photo)
    await phone.sync()
    #expect(phone.state == .synced)
    await laptop.sync()
    #expect(await laptop.file(hash, in: zone) == photo)
    // Once seen, it needs no connection.
    await fixture.server.fail(.unreachable)
    #expect(await laptop.file(hash, in: zone) == photo)
  }

  @Test func showsSingleThingsAndTheHeadersOfAnotherApp() async throws {
    let fixture = Fixture()
    let trips = try fixture.open("trips")
    let (home, _) = try trips.createZone("Mine", header: NewRecord(type: "tupa.note", payload: [:]))
    try trips.createZone(
      "Trip", header: header, more: [NewRecord(type: "tupa.task", payload: ["title": "Pack"])])
    await trips.sync()
    func open(_ device: String) throws -> RecordStore {
      try RecordStore(
        folder: fixture.folder.appending(path: device), account: "a", directory: "tupa.photo",
        server: fixture.server,
        personal: PersonalRecords(types: ["tupa.photo"], beside: "tupa.trip"), home: home)
    }
    let phone = try open("photos")
    // A photo can be added before the server was ever asked.
    try phone.write(
      home, (1...7).map { .create(type: "tupa.photo", ["title": .string("p\($0)")]) })
    await phone.sync()
    #expect(phone.state == .synced && phone.pending == 0)
    #expect(await titles(phone) == ["Kyoto"] + (1...7).map { "p\($0)" })
    let tablet = try open("tablet")
    await tablet.sync()
    #expect(await titles(tablet) == titles(phone))
    await fixture.server.fail(.unreachable)
    #expect(await titles(try open("tablet")) == titles(phone))
    // Trips are there to read only.
    let trip = try #require(phone.records.first { $0.type == "tupa.trip" })
    #expect(throws: RecordError.notFound) { try phone.write(trip.zoneId, [.remove(id: trip.id)]) }
  }

  @Test func aWiderProjectionPreservesOfflineWorkAndBackfillsOnlyMissingTypes() async throws {
    let fixture = Fixture()
    let source = try fixture.open("source")
    let (home, _) = try source.createZone("Mine",
      header: NewRecord(type: "tupa.note", payload: ["title": "Note"]),
      more: [NewRecord(type: "tupa.task", payload: ["title": "Task"])])
    await source.sync()
    let folder = fixture.folder.appending(path: "viewer")
    func open(_ types: Set<String>) throws -> RecordStore {
      try RecordStore(folder: folder, account: "a", directory: "tupa.note", server: fixture.server,
        personal: PersonalRecords(types: types), home: home)
    }
    let narrow = try open(["tupa.note"])
    await narrow.sync()
    #expect(await titles(narrow) == ["Note"])
    #expect(throws: RecordError.notFound) {
      try narrow.write(home, [.create(type: "tupa.task", [:])])
    }
    try narrow.write(home, [.create(type: "tupa.note", ["title": "Local"])])
    let files = try ZoneFiles(folder: folder, profile: "a/tupa.note")
    let before = try #require(files.load()[home])
    #expect(before.base.count == 1 && before.cursor == 2)
    let expanded = try open(["tupa.task", "tupa.note"])
    let during = try #require(files.load()[home])
    #expect(during.queue.first?.op == before.queue.first?.op)
    #expect(during.cursor == 2 && during.scan == 0)
    #expect(await titles(expanded) == ["Local", "Note"])
    await expanded.sync()
    #expect(await titles(expanded) == ["Local", "Note", "Task"])
    #expect(expanded.pending == 0)
    try expanded.write(home, [.create(type: "tupa.task", ["title": "Held"])])
    let again = try open(["tupa.note"])
    #expect(await titles(again) == ["Local", "Note"])
    #expect(try files.load()[home]?.base.count == 2)
    try again.write(home, [.create(type: "tupa.note", ["title": "Visible"])])
    await again.sync()
    #expect(again.pending == 1)
    #expect(try files.load()[home]?.queue.first?.type == "tupa.task")
    let restored = try open(["tupa.note", "tupa.task"])
    await restored.sync()
    #expect(restored.pending == 0)
    #expect(await titles(restored) == ["Held", "Local", "Note", "Task", "Visible"])
  }

  @Test func keepsSmallCopies() async throws {
    let fixture = Fixture()
    let store = try fixture.open()
    let (zone, id) = try store.createZone("Trip", header: header)
    try store.write(zone, [.update(id: id, [:], file: Data("large".utf8))])
    await store.sync()
    let hash = try #require(store.records.first?.payload["assetId"]?.string)
    #expect(await store.thumbnail(hash, in: zone) == nil)
    await store.keepThumbnail(Data("small".utf8), of: hash, in: zone)
    let laptop = try fixture.open("laptop")
    #expect(await laptop.thumbnail(hash, in: zone) == nil)
    await laptop.sync()
    #expect(await laptop.thumbnail(hash, in: zone) == Data("small".utf8))
    await fixture.server.fail(.unreachable)
    #expect(await store.thumbnail(hash, in: zone) == Data("small".utf8))
    #expect(await store.thumbnail("../device", in: zone) == nil)
  }

  @Test func followsTheZonesOfOthers() async throws {
    let fixture = Fixture()
    let (owner, guest) = (try fixture.open(), try fixture.open("guest"))
    let (zone, _) = try owner.createZone("Trip", header: header)
    await owner.sync()
    let access = JoinedZone(role: .edit, owner: "Zoe")
    await fixture.server.join(zone, access)
    await guest.sync()
    #expect(guest.joined == [zone: access])
    #expect(try fixture.open("guest").joined == [zone: access])
    var lost: [Record] = []
    guest.onLost = { lost = $0 }
    await fixture.server.join(zone, nil)
    await fixture.server.take(zone)
    await guest.sync()
    #expect(guest.records.isEmpty && guest.joined.isEmpty && lost.map(\.type) == ["tupa.trip"])
    #expect(try fixture.open("guest").records.isEmpty)
  }

  @Test func neverChoosesBetweenTwoRestoredQueues() async throws {
    let fixture = Fixture()
    let phone = try fixture.open("source")
    func snapshot(_ id: String) throws -> Data {
      let source = try ZoneFiles(folder: fixture.folder.appending(path: "source"), profile: "a/tupa.trip")
      return try JSONEncoder().encode(#require(source.load()[id]))
    }
    let (zone, id) = try phone.createZone("Trip", header: header)
    await phone.sync()
    let folder = fixture.folder.appending(path: "phone")
    let current = folder.appending(path: zone + ".json")
    let held = folder.appending(path: zone + ".held")
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let original = try snapshot(zone)
    try phone.write(zone, [.update(id: id, ["title": "Private edit"])])
    let pending = try snapshot(zone)
    try pending.write(to: held)
    try original.write(to: current)
    await fixture.server.join(zone, JoinedZone(role: .edit, owner: "Zoe"))
    let reopened = try fixture.open()
    #expect(reopened.records.isEmpty)
    _ = try reopened.createZone("Another", header: NewRecord(type: "tupa.trip", payload: ["title": "Visible"]))
    await reopened.sync()
    #expect(reopened.state == .blocked && reopened.pending == 0)
    #expect(await titles(reopened) == ["Visible"])
    #expect(try Data(contentsOf: current) == original)
    #expect(try Data(contentsOf: held) == pending)
  }

  @Test func oldDownloadCannotCrossARejoin() async throws {
    let fixture = Fixture()
    defer { try? FileManager.default.removeItem(at: fixture.folder) }
    let (owner, guest) = (try fixture.open(), try fixture.open("guest"))
    let (zone, id) = try owner.createZone("Trip", header: header)
    let bytes = Data("ticket".utf8)
    let hash = sha256(bytes)
    try owner.write(zone, [.update(id: id, [:], file: bytes)])
    await owner.sync()
    let server = fixture.server
    let editor = JoinedZone(role: .edit, owner: "Zoe")
    await server.join(zone, editor)
    await guest.sync()
    let files = try ZoneFiles(folder: fixture.folder.appending(path: "guest"), profile: "a/tupa.trip")
    for small in [false, true] {
      if small { await owner.keepThumbnail(bytes, of: hash, in: zone) }
      await server.delayNextFile {
        await server.join(zone, nil)
        let log = await server.take(zone)
        await guest.sync()
        await server.returnZone(zone, log)
        await server.join(zone, editor)
        await guest.sync()
      }
      let stale = small ? await guest.thumbnail(hash, in: zone) : await guest.file(hash, in: zone)
      #expect(stale == nil)
      #expect(guest.joined[zone] != nil)
      #expect(files.file(hash, zone: zone) == nil)
      #expect(await files.small(hash, zone: zone) == nil)
    }
    #expect(await guest.file(hash, in: zone) == bytes)
    #expect(await guest.thumbnail(hash, in: zone) == bytes)
  }

  @Test func rejectsBackwardDirectoryBeforeOpeningZones() async throws {
    let fixture = Fixture()
    let owner = try fixture.open()
    let (zone, _) = try owner.createZone("Trip", header: header)
    await owner.sync()
    let first = try #require(owner.records.first)
    var second = first
    second.id = uuid7()
    await fixture.server.join(zone, JoinedZone(role: .edit, owner: "Zoe"))
    await fixture.server.listing([first, second, first])
    await fixture.server.forget()
    let guest = try fixture.open("guest")
    await guest.sync()
    #expect(await fixture.server.asked == Array(repeating: "GET me/records", count: 3))
    #expect(guest.state == .blocked && guest.records.isEmpty && guest.joined.isEmpty)
    await guest.sync()
    #expect(guest.joined[zone]?.role == .edit && guest.records.count == 1)
  }

  @Test func recoversAfterAccessLoss() async throws {
    let fixture = Fixture()
    let (owner, guest) = (try fixture.open(), try fixture.open("guest"))
    let (zone, _) = try owner.createZone("Trip", header: header)
    await owner.sync()
    await fixture.server.join(zone, JoinedZone(role: .edit, owner: "Zoe"))
    await guest.sync()
    let bytes = Data("ticket".utf8)
    try guest.write(zone, [.create(type: "tupa.file", ["title": "Ticket"], file: bytes)])
    await fixture.server.hideRoles(true)
    await fixture.server.forget()
    await guest.sync()
    #expect(guest.pending == 1 && guest.state == .blocked)
    #expect(await fixture.server.asked.allSatisfy { $0.hasPrefix("GET ") })
    await fixture.server.hideRoles(false)
    await fixture.server.interruptAfterUpload()
    await guest.sync()
    #expect(guest.pending == 1)
    #expect(await fixture.server.assets[sha256(bytes)] == bytes)
    let review = try #require(guest.pendingRecords(zone).first)
    await fixture.server.loseUploadedBytes()
    await fixture.server.join(zone, nil)
    let log = await fixture.server.take(zone)
    await guest.sync()
    let reopened = try fixture.open("guest")
    #expect(reopened.records.isEmpty)
    #expect(await reopened.file(sha256(bytes), in: zone) == nil)
    #expect(reopened.pendingRecords(zone).isEmpty)
    #expect(throws: RecordError.notFound) { try reopened.recover(.export, review, in: zone) }
    await fixture.server.returnZone(zone, log)
    await fixture.server.join(zone, JoinedZone(role: .view, owner: "Zoe"))
    await fixture.server.hideRoles(true)
    await fixture.server.forget()
    await reopened.sync()
    #expect(reopened.records.isEmpty)
    await fixture.server.hideRoles(false)
    await reopened.sync()
    #expect(reopened.pending == 1 && reopened.state == .blocked)
    #expect(reopened.pendingRecords(zone).isEmpty)
    #expect(throws: RecordError.notFound) { try reopened.recover(.export, review, in: zone) }
    #expect(throws: RecordError.notFound) {
      try reopened.write(zone, [.create(type: "tupa.task", ["title": "No"])])
    }
    #expect(await fixture.server.asked.allSatisfy { $0.hasPrefix("GET ") })
    await fixture.server.join(zone, JoinedZone(role: .edit, owner: "Zoe"))
    await reopened.sync()
    await owner.sync()
    #expect(reopened.pending == 0)
    #expect(await titles(owner) == ["Kyoto", "Ticket"])
    #expect(await owner.file(sha256(bytes), in: zone) == bytes)
  }

  @Test func staleCachePublicationPreservesPendingFiles() async throws {
    let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: folder) }
    let files = try ZoneFiles(folder: folder, profile: "a/tupa.trip")
    let zone = uuid7()
    let bytes = Data("ticket".utf8)
    let hash = sha256(bytes)
    _ = await files.take(
      bytes, as: hash, zone: zone, room: nil, canKeep: { false }, canEvict: { _ in false })
    await files.keep(small: bytes, of: hash, zone: zone, canKeep: { false })
    #expect(files.file(hash, zone: zone) == nil)
    #expect(await files.small(hash, zone: zone) == nil)
    try files.keep(bytes, as: hash, zone: zone)
    try files.save(Zone(uploads: [hash]), id: zone)
    files.forgetBorrowed(zone)
    #expect(files.file(hash, zone: zone) == bytes)
    try files.lock(zone, zone: Zone(uploads: [hash]))
    files.forgetBorrowed(zone)
    #expect(files.file(hash, zone: zone) == bytes)
    let borrowed = uuid7()
    try files.keep(bytes, as: hash, zone: borrowed)
    files.forgetBorrowed(borrowed)
    #expect(files.file(hash, zone: borrowed) == nil)
  }

  @Test func cachePressureCannotEvictPendingSources() async throws {
    let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: folder) }
    let files = try ZoneFiles(folder: folder, profile: "a/tupa.trip")
    let source = Data("draft".utf8)
    let hash = sha256(source)
    try files.keep(source, as: hash, zone: "trip")
    let path = folder.appending(path: "files/trip/" + hash)
    try FileManager.default.setAttributes([.modificationDate: Date.distantPast], ofItemAtPath: path.path)
    let download = Data("cached".utf8)
    let saved = await files.take(download, as: sha256(download), zone: "trip", room: 1) {
      $0 != hash
    }
    #expect(saved && files.file(hash, zone: "trip") == source)
  }

  @Test func retriesMissingAttachment() async throws {
    let fixture = Fixture()
    let phone = try fixture.open()
    let (zone, id) = try phone.createZone("Trip", header: header)
    await phone.sync()
    let bytes = Data("ticket".utf8)
    try phone.write(zone, [.update(id: id, [:], file: bytes)])
    let path = fixture.folder.appending(path: "phone/files/" + zone + "/" + sha256(bytes))
    try FileManager.default.removeItem(at: path)
    await fixture.server.forget()
    await phone.sync()
    #expect(phone.state == .blocked && phone.pending == 1)
    try Data("bad".utf8).write(to: path)
    await phone.sync()
    #expect(await fixture.server.asked.allSatisfy { $0.hasPrefix("GET ") })
    try bytes.write(to: path)
    let restarted = try fixture.open()
    await restarted.sync()
    #expect(restarted.pending == 0 && restarted.state == .synced)
    #expect(await fixture.server.assets[sha256(bytes)] == bytes)
  }

  @Test func holdsEditsAcrossAReusedCursor() async throws {
    let fixture = Fixture()
    let original = String(repeating: "a", count: 32)
    await fixture.server.checkpoint(original)
    let phone = try fixture.open()
    let (zone, _) = try phone.createZone("Trip", header: header)
    await phone.sync()
    try phone.write(zone, [.create(type: "tupa.task", ["title": "Waiting"])])
    let operations = phone.pendingRecords(zone).first?.operations
    let again = try fixture.open()
    await fixture.server.forget()
    await fixture.server.checkpoint(String(repeating: "b", count: 32))
    await again.sync()
    #expect(again.blockedBy == .behind && again.pending == 1)
    #expect(again.pendingRecords(zone).first?.operations == operations)
    #expect(await fixture.server.asked.allSatisfy { $0.hasPrefix("GET ") })
    await fixture.server.checkpoint(original)
    await again.sync()
    #expect(again.pending == 0 && again.blockedBy == nil)
  }

  @Test func pausesAfterServerRollback() async throws {
    let fixture = Fixture()
    let phone = try fixture.open()
    let (zone, _) = try phone.createZone("Trip", header: header)
    await phone.sync()
    try phone.write(zone, [.create(type: "tupa.task", ["title": "Saved"])])
    await phone.sync()
    try phone.write(zone, [.create(type: "tupa.task", ["title": "Waiting"])])
    let log = await fixture.server.take(zone)
    await fixture.server.returnZone(zone, Array(log.prefix(1)))
    let again = try fixture.open()
    await again.sync()
    #expect(again.blockedBy == .behind && again.pending == 1)
    #expect(await titles(again) == ["Kyoto", "Saved", "Waiting"])
    await fixture.server.returnZone(zone, log)
    await again.sync()
    #expect(again.pending == 0 && again.blockedBy == nil)
  }

  @Test func makesIdsInOrder() {
    let ids = (0..<5000).map { _ in uuid7() }
    #expect(ids == ids.sorted() && Set(ids).count == ids.count)
    #expect(UUID(uuidString: ids[0]) != nil)
  }

  @Test func neverTurnsTheClockBack() {
    let future = "9999999999998-999999-device"
    #expect(Zone.tick(future, "device") > future)
  }
}
