import Foundation
import Synchronization
import Testing
import TupaMessages
import TupaRecords

@testable import HomeCore
@testable import TupaUploads

func record(_ type: String, _ payload: Payload = [:], id: String = uuid7(), zone: String = "home")
  -> Record
{
  let fields: JSON = [
    "id": .string(id), "zoneId": .string(zone), "type": .string(type), "payload": .object(payload),
    "schemaVersion": 1, "clocks": [:], "deleted": false, "updatedBy": "test",
    "createdAt": "2026-12-20T10:00:00.000Z", "updatedAt": "1797847200000-0000-test",
  ]
  return fields.decoded()!
}

/// The same cases as the web app's, so both show the same thing.
struct ReadingTests {
  @Test func groupsTypesIntoKinds() {
    let found = kinds(in: [
      .init(type: "tupa.photo", count: 3), .init(type: "tupa.video", count: 1),
      .init(type: "tupa.trip", count: 1), .init(type: "app.herbs.item", count: 2),
      .init(type: "tupa.novelty", count: 1), .init(type: "tupa.relation", count: 9),
    ])
    #expect(found.map(\.id) == ["photos", "trips", "videos", "app:app.herbs", "other"])
    #expect(found[0].count == 3 && found[0].types == ["tupa.photo"])
    let now = found.filter { $0.id != "photos" }
    let kept = keep(found, beside: now)
    #expect(kept.map(\.id) == found.map(\.id) && kept[0].count == 0)
    #expect(keep(now, beside: found) == found)
    let books = kinds(in: [
      .init(type: "tupa.book", count: 3), .init(type: "app.books.list", count: 1),
    ])
    #expect(books.map(\.id) == ["books"] && books[0].count == 4)
  }

  @Test func setsLatinNamesApartInChinese() throws {
    let who: [Messages.Piece] = [.tag("b", "Mia"), .text("能打开")]
    let words = Words(try messages(language: "zh-Hans"), locale: Locale(identifier: "zh_CN"))
    #expect(words.apart(who) == [.tag("b", "Mia"), .text(" 能打开")])
    #expect(words.apart([.tag("b", "小明"), .text("能打开")]) == [.tag("b", "小明"), .text("能打开")])
  }

  @Test func readsAnyRecord() {
    let one = record(
      "app.herbs.item",
      [
        "title": " Thyme ", "assetId": "abc", "tags": ["green", "dry"], "empty": "",
        "zoneRef": .string(uuid7()), "potV1": ["size": 3, "place": "Window"], "isDry": true,
      ])
    #expect(title(of: one) == "Thyme")
    #expect(
      facts(of: one.payload).map { $0.path.joined(separator: ".") } == [
        "title", "isDry", "potV1.place", "potV1.size", "tags",
      ])
    #expect(facts(of: one.payload).last?.value == "green, dry")
    let twice = facts(of: [
      "timeZone": "Asia/Tokyo", "place": ["name": "Kyoto", "timeZone": "Asia/Tokyo"],
      "shares": [["minor": 620], ["minor": 620]],
    ])
    #expect(twice.count { $0.path.last == "timeZone" } == 1)
    #expect(twice.count { $0.path.last == "minor" } == 2)
    let place: JSON = ["name": "Nara", "country": "JP", "timeZone": "Asia/Tokyo"]
    let trip = facts(of: [
      "photo": ["url": "https://example.org/1.jpg", "author": "Ana"],
      "destinations": [place, place],
    ])
    #expect(trip.map(\.value) == ["Nara, Nara"])
    #expect(title(of: record("tupa.note", ["content": "First line\nSecond"])) == "First line")
    #expect(title(of: record("tupa.visit")) == nil)
    #expect(readable("startDay") == "Start day" && readable("itineraryV1") == "Itinerary")
  }

  @Test(arguments: [
    ("%PDF-1.7", "application/pdf"), ("GIF89a", "image/gif"), ("....ftypheic", "image/heic"),
    ("....ftypqt  ", "video/quicktime"), ("....ftypisom", "video/mp4"),
    ("....ftypM4A ", "audio/mp4"),
    ("RIFF1234WEBP", "image/webp"),
  ]) func tellsFilesByTheirBytes(head: String, mime: String) {
    #expect(sniff(Data(head.utf8)) == mime)
    #expect(sniff(Data("hello".utf8)) == nil)
  }

  /// The web app runs the same list.
  @Test func sortsFilesByThemselves() throws {
    let list = URL(filePath: #filePath).deletingLastPathComponent().appending(path: "files.json")
    for file in try JSONDecoder().decode([[String?]].self, from: Data(contentsOf: list)) {
      let data = Data(file[1]!.unicodeScalars.map { UInt8($0.value) })
      let mime = sniff(data) ?? Formats.shared.mime(ofName: file[0]!)
      #expect(mime == file[3], "\(file[0]!)")
      #expect(Formats.shared.type(of: mime).rawValue == file[2], "\(file[0]!)")
    }
  }

  @Test func readsTheClockOfTheCamera() {
    let taken = "2026:10:04 17:12:00"
    let home = TimeZone(identifier: "America/Los_Angeles")!
    #expect(CameraNotes.takenAt(taken, offset: "+09:00", home: home) == "2026-10-04T17:12:00+09:00")
    #expect(
      CameraNotes.takenAt(taken, offset: nil, satellites: "2026-10-04T08:12:03Z", home: home)
        == "2026-10-04T17:12:00+09:00")
    #expect(CameraNotes.takenAt(taken, offset: nil, home: home) == "2026-10-04T17:12:00-07:00")
    #expect(CameraNotes.takenAt("0000:00:00 00:00:00", offset: nil, home: home) == nil)
    #expect(CameraNotes.location(0, 0) == nil && CameraNotes.location(35, 135) != nil)
  }
}

struct ReaderTests {
  func zone(_ id: String, personal: Bool, _ types: [String: Int], _ people: [Inventory.Person] = [])
    -> Inventory.Zone
  {
    Inventory.Zone(
      id: id, name: id, personal: personal, header: personal ? nil : record("tupa.trip", zone: id),
      types: types.sorted { $0.key < $1.key }.map { .init(type: $0.key, count: $0.value) },
      files: 0, bytes: 0, changedAt: nil, people: people)
  }

  @Test func findsEveryoneWhoCanOpenAThing() {
    let home = zone("home", personal: true, ["tupa.photo": 3, "tupa.note": 2, "tupa.relation": 4])
    let trip = zone(
      "trip", personal: false, ["tupa.trip": 1, "tupa.event": 5],
      [.init(id: "mia", via: .member, name: "Mia", role: .edit, state: .active, expiresAt: nil)])
    let known: JSON = [
      "personalTokens": [["id": "t1", "scope": "read", "zoneId": .null, "expiresAt": .null]],
      "apps": [
        [
          "appId": "gpt",
          "grants": [
            [
              "kind": "app", "zoneId": .null, "expiresAt": 1_800_000_000_000, "types": [],
              "connection": ["clientName": "ChatGPT"], "access": [],
              "apps": [["app": "trip", "mode": "write"]],
            ],
            [
              "kind": "evidence", "id": "g", "zoneId": "home", "expiresAt": 1_800_000_000_000,
              "connection": ["clientName": "ChatGPT"], "access": ["selectionCount": 1],
            ],
          ],
        ]
      ],
    ]
    let doors = doors(of: known, selections: ["g": ["photo-1"]])
    #expect(readers(of: trip, doors: doors).map(\.id) == ["mia", "t1", "gpt"])
    #expect(readers(of: trip, doors: doors).last?.can == .edit)
    let photo = record("tupa.photo", id: "photo-1")
    #expect(readers(of: home, doors: doors, record: photo).map(\.can) == [.view, .fields])
    #expect(readers(of: home, doors: doors, record: record("tupa.photo")).map(\.id) == ["t1"])

    let apps = doors.filter { $0.reader.sort == .app }
    // The token reads all of it. ChatGPT has the trip and one photo that was picked.
    let all = openKinds([home, trip], doors: doors, who: .apps)
    #expect(all.total == 11 && all.kinds["photos"] == 3 && all.kinds["plans"] == 5)
    #expect(openKinds([home, trip], doors: apps, who: .apps).total == 7)
    let shared = openKinds([home, trip], doors: doors, who: .people)
    #expect(shared.total == 6 && shared.kinds["photos"] == nil)
    let open = openThings([home, trip], doors: apps)
    #expect(open.count == 7)
    #expect(open.readers.map { $0.name ?? $0.id } == ["ChatGPT", "Mia"])
    // Whoever was only invited opens nothing yet, and a trip in the bin belongs to nobody's list.
    var asked = trip
    asked.people[0].state = .invited
    #expect(openThings([home, asked], doors: []).count == 0)
    #expect(reach([home, asked], doors: []).map(\.reader.isWaiting) == [true])
    let back = readersOnce(record("tupa.trip"), in: asked, doors: apps)
    #expect(back.map(\.id) == ["mia", "gpt"])
    (asked.header, asked.types) = (nil, [])
    #expect(reach([home, asked], doors: []).isEmpty)
    #expect(readersOnce(record("tupa.trip"), in: asked, doors: apps).map(\.id) == ["mia", "gpt"])
    #expect(
      appScopes([home, trip], doors: apps, view: .things) == [
        .init(zoneId: "home", ids: ["photo-1"]), .init(zoneId: "trip"),
      ])
    #expect(
      home.things == 5 && trip.things == 6 && trip.contents == [.init(type: "tupa.event", count: 5)]
    )
  }
}

struct WordTests {
  func words(_ language: String) throws -> Words {
    Words(
      try messages(language: language), locale: Locale(identifier: language),
      home: TimeZone(identifier: "America/Los_Angeles")!)
  }
  @Test func namesReadersInsideASentence() throws {
    let (en, link) = (try words("en"), Reader(id: "link", sort: .link, can: .view))
    let sam = Reader(id: "sam", sort: .person, name: "Sam", can: .edit)
    #expect(en.readers([link]) == ["Anyone with the link"])
    #expect(en.list(en.readers([link, sam, sam])) == "Sam and anyone with the link")
    #expect(!en.bytes(0).contains("Zero"))
    #expect(
      en.t("home.openToAll", ["names": "Sam", "count": 1]).contains("open it."))
  }
  @Test func writesValuesInTheLanguage() throws {
    let (en, zh) = (try words("en"), try words("zh-Hans"))
    let taken = Fact(path: ["takenAt"], value: "2026-10-04T17:12:00+09:00")
    // The clock of the place, not of the reader.
    #expect(en.value(taken).contains("5:12"))
    #expect(zh.value(taken).contains("10月4日"))
    #expect(en.value(Fact(path: ["mime"], value: "application/pdf")) == "PDF")
    #expect(en.value(Fact(path: ["amountMinor"], value: 1250), currency: "EUR").contains("12.50"))
    #expect(en.value(Fact(path: ["amountMinor"], value: 1250), currency: "JPY").contains("1,250"))
    #expect(zh.list(["Mia", "ChatGPT", "Mia"]) == "Mia 和 ChatGPT")
    #expect(en.word("shelfMark") == "Shelf mark")
  }
  @Test func namesEveryKindInEveryLanguage() throws {
    let all = [
      "trips", "photos", "videos", "audio", "documents", "notes", "plans", "books", "people",
      "places", "money", "letters", "fitness", "other",
    ]
    for language in Messages.languages {
      let words = try words(language)
      for id in all {
        #expect(words.kind(Kind(id: id, icon: "", types: [], count: 1)) != "kind." + id)
      }
    }
  }
}

/// A server in memory that answers what the app asks for.
final class FakeServer: Sendable {
  struct State {
    var records: [String: JSON] = [:]
    var files: Set<String> = []
    var calls: [String] = []
    var failure: DataFailure?
    var refuses: Set<String> = []
  }
  let state = Mutex(State())
  var api: DataServer { DataServer { try self.answer($0, $1, $3) } }
  func fail(_ failure: DataFailure?) { state.withLock { $0.failure = failure } }

  func answer(_ path: String, _ method: String, _ body: Data?) throws -> Data {
    try state.withLock { state in
      if let failure = state.failure { throw failure }
      state.calls.append(method + " " + path)
      if path == "assets/capabilities" { return Data(#"{"directMaxBytes":1000}"#.utf8) }
      if path.hasPrefix("assets/") {
        state.files.insert(String(path.dropFirst(7)))
        return Data("{}".utf8)
      }
      if path.hasPrefix("records?") {
        let query = URLComponents(string: "/" + path)!.queryItems!
        func value(_ name: String) -> String? { query.first { $0.name == name }?.value }
        let found = state.records.values.filter {
          $0["source"]?.string == value("source")
            && $0["deleted"]?.bool == (value("deleted") == "1")
            && (value("type") == nil || $0["type"]?.string == value("type"))
        }
        return try JSONEncoder().encode(["items": found])
      }
      if path == "me/data/erase" { return Data(#"{"done":true}"#.utf8) }
      let input = try JSONDecoder().decode(JSON.self, from: body ?? Data("{}".utf8))
      let operations = input["operations"]?.array ?? []
      if operations.contains(where: { state.refuses.contains($0["id"]!.string!) }) {
        throw DataFailure.refused(status: 409, code: "in_use")
      }
      for one in operations {
        let id = one["id"]!.string!
        var fields = state.records[id]?.object ?? record(one["type"]?.string ?? "", id: id).fields
        if let source = one["source"] { fields["source"] = source }
        if let patch = one["patch"] { fields["payload"] = patch }
        if let deleted = one["deleted"] { fields["deleted"] = deleted }
        state.records[id] = .object(fields)
      }
      return Data("{}".utf8)
    }
  }
}
extension Record { fileprivate var fields: Payload { (try? JSON(encoding: self).object) ?? [:] } }

@MainActor struct UploadTests {
  let server = FakeServer()
  let folder = URL.temporaryDirectory.appending(path: uuid7())
  func uploads() throws -> Uploads {
    try Uploads(folder: folder, zone: "home", server: server.api, pauses: [.milliseconds(20)]) {
      _ in
      .init(
        payload: ["takenAt": "2026-10-04T17:12:00+09:00", "title": "never"], thumbnail: Data([1]))
    }
  }
  func file(_ text: String) throws -> URL {
    let url = URL.temporaryDirectory.appending(path: uuid7())
    try Data(text.utf8).write(to: url)
    return url
  }
  func settle(_ uploads: Uploads, until isDone: () -> Bool) async throws {
    for _ in 0..<500 where !isDone() { try await Task.sleep(for: .milliseconds(10)) }
    #expect(isDone())
  }
  func left() throws -> Int {
    try FileManager.default.contentsOfDirectory(atPath: folder.path).count
  }

  @Test func keepsAPhotoAndAFile() async throws {
    let uploads = try uploads()
    try uploads.add(file("GIF89a"), name: "Evening.gif")
    try uploads.add(file("%PDF-1"), name: "Ticket.pdf")
    try await settle(uploads) { uploads.waiting == 0 }
    #expect(uploads.added == 2 && uploads.failures.isEmpty)
    let records = server.state.withLock { $0.records.values.map { $0 } }
    #expect(Set(records.compactMap { $0["type"]?.string }) == ["tupa.photo", "tupa.file"])
    let photo = records.first { $0["type"]?.string == "tupa.photo" }?["payload"]
    #expect(photo?["title"]?.string == "Evening.gif" && photo?["takenAt"] != nil)
    #expect(photo?["mime"]?.string == "image/gif")
    #expect(server.state.withLock { $0.files.contains { $0.hasSuffix("/thumbnail") } })
    #expect(try left() == 0)

    // Again the same: nothing is kept twice.
    uploads.begin()
    try uploads.add(file("%PDF-1"), name: "Copy.pdf")
    try await settle(uploads) { uploads.waiting == 0 }
    #expect(uploads.added == 0 && uploads.known == 1)
    #expect(server.state.withLock { $0.records.count } == 2)
  }

  @Test func givesAFileAnotherKind() async throws {
    let uploads = try uploads()
    try uploads.add(file("hello"), name: "Something.xyz")
    try await settle(uploads) { uploads.waiting == 0 }
    let old = try #require(server.state.withLock { $0.records.values.first })
    let record = try JSONDecoder().decode(Record.self, from: JSONEncoder().encode(old))
    #expect(record.fileType == .other)
    try await server.api.refile(record, as: .document)
    let now = server.state.withLock { $0.records.values.filter { $0["deleted"]?.bool != true } }
    #expect(now.count == 1 && now[0]["type"]?.string == "tupa.file")
    // The day it was added stays, although the record is new.
    var says = try #require(old["payload"]?.object)
    says["addedAt"] = .string(record.createdAt)
    #expect(now[0]["payload"] == .object(says) && now[0]["source"] == old["source"])
    #expect(server.state.withLock { $0.calls.contains("POST me/data/erase") })

    // It is still known, whatever kind it has now.
    uploads.begin()
    try uploads.add(file("hello"), name: "Something.xyz")
    try await settle(uploads) { uploads.waiting == 0 }
    #expect(uploads.known == 1)
  }

  /// The library of the phone can be slower than the server.
  @Test func countsEverythingThatWasChosenTogether() async throws {
    let uploads = try uploads()
    uploads.begin()
    for text in ["a", "b"] {
      try uploads.add(file(text), name: "\(text).txt")
      try await settle(uploads) { uploads.waiting == 0 }
    }
    #expect(uploads.added == 2)
    uploads.begin()
    #expect(uploads.added == 0)
  }

  @Test func takesBackExactlyWhatARoundHasAdded() async throws {
    let uploads = try uploads()
    try uploads.add(file("%PDF-1"), name: "Old.pdf")
    try await settle(uploads) { uploads.waiting == 0 }
    let old = uploads.fresh
    uploads.begin()
    try uploads.add(file("%PDF-1"), name: "Old.pdf")
    try uploads.add(file("%PDF-2"), name: "New.pdf")
    try await settle(uploads) { uploads.waiting == 0 }
    #expect(uploads.known == 1 && uploads.fresh.count == 1)
    try await uploads.undo(uploads.fresh)
    let left = server.state.withLock { state in
      state.records.filter { $0.value["deleted"]?.bool != true }.map(\.key)
    }
    #expect(left == old)
  }

  @Test func bringsADeletedFileBack() async throws {
    let uploads = try uploads()
    try uploads.add(file("%PDF-1"), name: "Ticket.pdf")
    try await settle(uploads) { uploads.waiting == 0 }
    server.state.withLock { state in
      for (id, one) in state.records {
        var fields = one.object!
        fields["deleted"] = true
        state.records[id] = .object(fields)
      }
    }
    uploads.begin()
    try uploads.add(file("%PDF-1"), name: "Ticket.pdf")
    try await settle(uploads) { uploads.waiting == 0 }
    #expect(uploads.added == 1)
    #expect(server.state.withLock { $0.records.values.map { $0["deleted"]?.bool } } == [false])
  }

  @Test func waitsForAConnectionAlsoAfterARestart() async throws {
    server.fail(.offline)
    let first = try uploads()
    try first.add(file("%PDF-1"), name: "Ticket.pdf")
    try await settle(first) { first.stopped == .offline }
    #expect(first.waiting == 1)
    first.close()

    let second = try uploads()
    #expect(second.waiting == 1)
    server.fail(nil)
    second.resume()
    try await settle(second) { second.waiting == 0 }
    #expect(second.added == 1 && second.stopped == nil)
    #expect(try left() == 0)
  }

  @Test func stopsWhenTheServerIsFull() async throws {
    server.fail(.refused(status: 413, code: "quota_exceeded"))
    let uploads = try uploads()
    try uploads.add(file("%PDF-1"), name: "Ticket.pdf")
    try await settle(uploads) { uploads.stopped == .full }
    #expect(uploads.waiting == 1 && uploads.failures.isEmpty)
    uploads.close()
  }

  @Test func namesAnEmptyFileAndTheKindsOfTheOthers() async throws {
    let uploads = try uploads()
    try uploads.add(file(""), name: "Scan.pdf")
    try uploads.add(file("%PDF-1"), name: "Ticket.pdf")
    try await settle(uploads) { uploads.waiting == 0 }
    #expect(uploads.failures.map(\.reason) == [.empty])
    #expect(uploads.types == ["tupa.file"])
  }

  @Test func namesWhatCannotBeAddedAndTriesAgain() async throws {
    let uploads = try uploads()
    try uploads.add(file(String(repeating: "a", count: 2000)), name: "Film.txt")
    try await settle(uploads) { uploads.waiting == 0 }
    #expect(uploads.failures.map(\.reason) == [.large])
    #expect(try left() == 0)

    server.fail(.refused(status: 422, code: "invalid"))
    try uploads.add(file("b"), name: "B.txt")
    try await settle(uploads) { uploads.failures.count == 2 }
    // It is still here after a restart, until someone decides.
    let again = try self.uploads()
    #expect(again.failures.map(\.name) == ["B.txt"] && again.waiting == 0)
    server.fail(nil)
    again.retry()
    try await settle(again) { again.added == 1 }
    #expect(try left() == 0 && again.failures.isEmpty)
  }
}

struct BinTests {
  @Test func deletesPaymentsBeforePeopleAndTheTripLast() {
    let trip = record("tupa.trip", id: "trip")
    let records = [trip, record("tupa.participant"), record("tupa.event"), record("tupa.purchase")]
    #expect(
      inOrder(records, header: "trip").map(\.type) == [
        "tupa.purchase", "tupa.event", "tupa.participant", "tupa.trip",
      ])
  }
}

@MainActor struct LibraryTests {
  let folder = URL.temporaryDirectory.appending(path: uuid7())
  /// Answers with one zone and two pages of notes.
  final class Notes: Sendable {
    let isOffline = Mutex(false)
    let notes = (0..<3).map { record("tupa.note", ["title": .string("Note \($0)")]) }
    var api: DataServer {
      DataServer { path, _, _, body in
        if self.isOffline.withLock({ $0 }) { throw DataFailure.offline }
        switch path {
        case "me/data":
          return try JSONEncoder().encode(
            Inventory(
              zones: [
                .init(
                  id: "home", name: "Personal", personal: true, header: nil,
                  types: [.init(type: "tupa.note", count: 3)], files: 0, bytes: 9, changedAt: 1,
                  people: [])
              ], quota: 10))
        case "me/data/records":
          let isFirst = try JSONDecoder().decode(JSON.self, from: body!)["after"] == nil
          let items = (isFirst ? self.notes.prefix(2) : self.notes.suffix(2))
            .map { Item(record: $0, bytes: nil, thumbnail: false, occurred: $0.createdAt) }
          let last = Page.Cursor(occurred: "x", id: "y", zoneId: "home")
          return try JSONEncoder().encode(Page(items: Array(items), next: isFirst ? last : nil))
        case "assistant": return Data(#"{"settings":{"host":"api.example.test"}}"#.utf8)
        default: return Data("{}".utf8)
        }
      }
    }
  }

  @Test func aLateAnswerCannotRecreateTheCacheAfterSignOut() async throws {
    let (started, begin) = AsyncStream<Void>.makeStream()
    let (released, release) = AsyncStream<Void>.makeStream()
    let api = DataServer { _, _, _, _ in
      begin.finish()
      for await _ in released {}
      return Data("private".utf8)
    }
    let library = Library(server: api, folder: folder)
    let delayed = Task { try await library.server.send("me/data", "GET", nil, nil) }
    for await _ in started {}
    library.close()
    try? FileManager.default.removeItem(at: folder)
    release.finish()
    await #expect(throws: DataFailure.signedOut) { try await delayed.value }
    #expect(!FileManager.default.fileExists(atPath: folder.path))
    await #expect(throws: DataFailure.signedOut) { try await library.server.inventory() }
  }

  @Test func serviceFailureCanUseTheLastAnswerButDenialForgetsIt() async throws {
    let status = Mutex(200)
    let api = DataServer { _, _, _, _ in
      let code = status.withLock { $0 }
      if code == 200 { return Data("private".utf8) }
      if code == 0 { throw DataFailure.offline }
      throw DataFailure.refused(status: code, code: "refused")
    }
    let library = Library(server: api, folder: folder)
    let send = library.server.send
    let answer = try await send("me/data", "GET", nil, nil)
    status.withLock { $0 = 503 }
    let cached = try await send("me/data", "GET", nil, nil)
    #expect(cached == answer)
    status.withLock { $0 = 403 }
    await #expect(throws: DataFailure.refused(status: 403, code: "refused")) {
      try await send("me/data", "GET", nil, nil)
    }
    status.withLock { $0 = 0 }
    await #expect(throws: DataFailure.offline) { try await send("me/data", "GET", nil, nil) }
  }

  @Test func keepsFileSizeInTheNextPageRequest() async throws {
    let server = DataServer { path, method, _, body in
      #expect(path == "me/data/records" && method == "POST")
      let raw = try JSONSerialization.jsonObject(with: #require(body)) as? [String: Any]
      #expect(raw?["duplicates"] as? String == "zones")
      if let after = raw?["after"] as? [String: Any] {
        #expect(after["bytes"] as? Int == 5_000_000_000)
        #expect(after["named"] == nil)
        return Data(#"{"items":[],"next":null}"#.utf8)
      }
      return Data(
        #"{"items":[],"next":{"occurred":"2027-01-01T00:00:00Z","id":"file","zoneId":"home","bytes":5000000000}}"#.utf8)
    }
    var query = Query(view: .entries)
    query.by = "size"
    query.duplicates = .zones
    query.after = try await server.records(query).next
    #expect(query.after != nil)
    let last = try await server.records(query)
    #expect(last.next == nil)
  }

  @Test func onlyRetriesLegacyWordSearchWhenSafe() async {
    let status = Mutex(400)
    let server = DataServer { _, _, _, body in
      let query = try JSONDecoder().decode(Query.self, from: #require(body))
      if query.by != nil || query.duplicates != nil {
        throw DataFailure.refused(status: status.withLock { $0 }, code: "refused")
      }
      return Data(#"{"items":[],"next":null}"#.utf8)
    }
    let listing = Listing(Library(server: server, folder: folder))
    var query = Query()
    query.q = "ticket"
    query.by = "size"
    await listing.show(.things(query))
    #expect(listing.failed)
    query.by = "name"
    query.duplicates = .records
    await listing.show(.things(query))
    #expect(listing.failed)
    query.duplicates = nil
    status.withLock { $0 = 403 }
    await listing.show(.things(query))
    #expect(listing.failed)
    status.withLock { $0 = 400 }
    await listing.show(.things(query))
    #expect(!listing.failed)
  }

  @Test func keepsSeparateCopiesWhenTwoZonesUseTheSameRecordID() async {
    let server = DataServer { _, _, _, body in
      let first = try JSONDecoder().decode(JSON.self, from: body!)["after"] == nil
      let one = record("tupa.file", id: "same", zone: first ? "home" : "away")
      let item = Item(record: one, bytes: 1024, thumbnail: false, occurred: one.createdAt)
      let cursor = Page.Cursor(occurred: one.createdAt, id: one.id, zoneId: one.zoneId)
      return try JSONEncoder().encode(Page(items: [item], next: first ? cursor : nil))
    }
    let listing = Listing(Library(server: server, folder: folder))
    let query = Question.things(Query(view: .entries))
    await listing.show(query)
    await listing.more()
    #expect(listing.items?.map { $0.record.zoneId } == ["home", "away"])
    await listing.show(query)
    #expect(listing.items?.count == 2)
  }

  @Test func readsOnAndIsStillThereWithoutAConnection() async throws {
    let notes = Notes()
    let library = Library(server: notes.api, folder: folder)
    await library.load()
    #expect(library.overview?.things == 3 && library.overview?.assistant == "api.example.test")
    let question = Question.list(of: library.overview!, kind: nil, who: .all, search: " ")
    let listing = Listing(library)
    await listing.show(question)
    #expect(listing.items?.count == 2 && listing.hasMore)
    await listing.more()
    // One of them stood on both pages.
    #expect(listing.items?.map(\.id) == notes.notes.map(\.id) && !listing.hasMore)
    await listing.show(question)
    #expect(listing.items?.count == 3)

    notes.isOffline.withLock { $0 = true }
    let later = Library(server: notes.api, folder: folder)
    await later.load()
    #expect(later.overview == library.overview && !later.failed)
    let list = Listing(later)
    await list.show(question)
    #expect(list.items?.count == 2 && !list.failed)
    await list.show(.bin)
    #expect(list.failed)
  }

  @Test func showsTheLastFilesForAnHour() async throws {
    let asked = Mutex<[String]>([])
    let api = DataServer { _, _, _, body in
      let query = try JSONDecoder().decode(Query.self, from: body!)
      let ids = query.within?.first?.ids ?? []
      asked.withLock { $0 = ids }
      // The server has an order of its own.
      let items = ids.sorted().map {
        Item(record: record("tupa.file", id: $0), bytes: 1, thumbnail: false, occurred: "x")
      }
      return try JSONEncoder().encode(Page(items: items, next: nil))
    }
    let library = Library(server: api, folder: folder)
    let added = Date(timeIntervalSince1970: 1_797_847_200)
    let ids = ["f", "e", "d", "c", "b", "a"]
    let items = try await library.arrived(ids, now: added.addingTimeInterval(60))
    #expect(items.map(\.id) == ["a", "b", "c", "d", "e"])
    #expect(asked.withLock { $0 }.count == 5)
    let later = try await library.arrived(ids, now: added.addingTimeInterval(3700))
    #expect(later.isEmpty)
    #expect(try await library.arrived([]).isEmpty)
  }

  @Test func asksForWhatIsChosen() {
    let zone = Inventory.Zone(
      id: "trip", name: "Trip", personal: false, header: record("tupa.trip", zone: "trip"),
      types: [],
      files: 0, bytes: 0, changedAt: nil, people: [])
    let overview = Overview(
      inventory: Inventory(zones: [zone], quota: 1), doors: [], assistant: nil)
    guard
      case .things(let inside) = Question.list(
        of: overview, kind: nil, who: .people, search: "tea ", inside: zone)
    else { return }
    #expect(inside.view == .entries && inside.q == "tea" && inside.shared == true)
    #expect(inside.within == [.init(zoneId: "trip")])
    guard case .things(let apps) = Question.list(of: overview, kind: nil, who: .apps, search: "")
    else { return }
    // No app opens anything, so the list is empty and not everything.
    #expect(apps.view == .things && apps.within == [])
    // Words are looked for inside the trips too.
    guard case .things(let words) = Question.list(of: overview, kind: nil, who: .all, search: "tea")
    else { return }
    #expect(words.view == .entries && words.within == nil)
    // Mia is in no trip here, so what only Mia can open is nothing, and not every shared trip.
    let mia = Reach(reader: Reader(id: "mia", sort: .person, name: "Mia", can: .view), count: 0)
    guard
      case .things(let shared) = Question.list(
        of: overview, kind: nil, who: .people, search: "", reader: mia)
    else { return }
    #expect(shared.within == [])
  }
}

/// The same cases as `web/core/server/room.test.ts`.
struct ServerTests {
  static let billion = 1_000_000_000
  static func status(_ place: String, disk: Int?, files: Int?, records: Int?, quota: Int) throws
    -> ServerStatus
  {
    func text(_ number: Int?) -> String { number.map(String.init) ?? "null" }
    let json = """
      {"version": 1, "place": "\(place)", "issues": ["from_a_newer_server", "disk_low"],
       "records": {"name": "D1", "bytes": 1000, "included": \(text(records))},
       "files": {"name": "R2", "state": "ok", "bytes": \(billion), "count": 3, "included": \(text(files))},
       "disk": \(disk.map { "{\"free\": \($0), \"total\": \(100 * billion)}" } ?? "null"),
       "account": {"used": \(billion), "quota": \(quota)},
       "services": [{"id": "photos", "name": null, "on": false}]}
      """
    return try JSONDecoder().decode(ServerStatus.self, from: Data(json.utf8))
  }

  @Test func saysHowMuchFitsAndWhatItCosts() throws {
    let billion = Self.billion
    let cloud = try Self.status(
      "cloudflare", disk: nil, files: 10 * billion, records: billion, quota: 9 * billion)
    #expect(cloud.room == 8 * billion && cloud.cost == .gratis)
    var unknown = cloud
    unknown.records.bytes = nil
    #expect(unknown.cost == nil)
    unknown = cloud
    unknown.records.included = nil
    #expect(unknown.cost == nil)
    #expect(cloud.problems == [.diskLow])
    #expect(abs(cloud.share() - 1 / 9) < 0.001)
    let large = try Self.status(
      "cloudflare", disk: nil, files: 10 * billion, records: billion, quota: 20 * billion)
    #expect(large.cost == nil)
    let home = try Self.status(
      "local", disk: 5 * billion, files: nil, records: nil, quota: 9 * billion)
    #expect(home.room == 5 * billion && home.cost == .own)
    #expect(try Self.status("aws", disk: nil, files: nil, records: nil, quota: 1).cost == .aws)
    #expect(try Self.status("aws", disk: nil, files: nil, records: nil, quota: 1).room == 0)
  }

  @Test func theSliderHasRoundSteps() {
    #expect([1, 150, 201, 2586, 60_000].map { step(for: $0) } == [1, 1, 2, 20, 500])
  }
}

struct ProblemTests {
  static func problem(_ report: String) throws -> Problem {
    let json = """
      {"id": "\(String(repeating: "a", count: 32))", "firstAt": 1798000000000,
       "lastAt": 1798100000000, "count": 3, "report": \(report)}
      """
    return try JSONDecoder().decode(Problem.self, from: Data(json.utf8))
  }

  /// The same words as `problemText` in `packages/shared/schemas/src/problems.ts`.
  @Test func saysExactlyWhatWouldBeSent() throws {
    let crash = try Self.problem(
      """
      {"app": "trip", "platform": "ios", "version": "2.0.1", "system": "iOS 26.1", "kind": "crash",
       "name": "SIGSEGV", "message": null, "frames": ["Trip+0x1a2b3c"], "build": "AB-12"}
      """)
    #expect(
      crash.text == """
        trip (ios) stopped by itself
        SIGSEGV

          Trip+0x1a2b3c

        Version: 2.0.1
        System: iOS 26.1
        Build: AB-12
        Times: 3, from 2026-12-23 to 2026-12-24
        """)
    let address = crash.address.absoluteString
    #expect(address.contains("Trip%2B0x1a2b3c") && !address.contains("+"))
    let sent = URLComponents(url: crash.address, resolvingAgainstBaseURL: false)?.queryItems
    #expect(sent?.last?.value == "```\n\(crash.text)\n```")
  }

  @Test func namesTheAppAndThePlace() throws {
    let words = Words(try messages(language: "en"), locale: Locale(identifier: "en_US"))
    let web = try Self.problem(
      """
      {"app": "home", "platform": "web", "version": "1", "system": "Chrome 143, Mac",
       "kind": "from_a_newer_server", "name": "TypeError", "message": "is not a function",
       "frames": []}
      """)
    #expect(words.title(web) == "Tupa had an error")
    #expect(words.detail(web).hasPrefix("Browser · last ") && words.detail(web).hasSuffix(" · 3×"))
    #expect(web.text.contains("TypeError: is not a function\n\nVersion: 1"))
    let server = try Self.problem(
      """
      {"app": "server", "platform": "server", "version": "1", "system": "Node 24", "kind": "error",
       "name": "Error", "message": null, "frames": []}
      """)
    #expect(words.title(server) == "The server had an error")
    #expect(words.detail(server).hasPrefix("last "))
  }
}

@Test func listsWhatEachAssistantCanOpen() {
  let known: JSON = [
    "apps": [
      [
        "appId": "gpt",
        "grants": [
          [
            "kind": "app", "zoneId": "home", "expiresAt": 1_800_000_000_000, "types": [],
            "connection": ["clientName": "ChatGPT", "redirectHost": "chatgpt.com"],
            "access": [
              ["type": "tupa.note", "mode": "read"], ["type": "tupa.book", "mode": "read"],
            ],
            "apps": [["app": "trip", "mode": "write"]],
          ]
        ],
      ],
      [
        "appId": "herbs",
        "grants": [["kind": "app", "zoneId": "home", "types": ["app.herbs.item"]]],
      ],
    ]
  ]
  let home = Inventory.Zone(
    id: "home", name: "home", personal: true, header: nil,
    types: [.init(type: "tupa.note", count: 2), .init(type: "tupa.book", count: 3)], files: 0,
    bytes: 0, changedAt: nil, people: [])
  let overview = Overview(
    inventory: Inventory(zones: [home], quota: 1), doors: doors(of: known), assistant: nil)
  let assistants = overview.assistants
  #expect(assistants.map(\.name) == ["ChatGPT"] && assistants[0].host == "chatgpt.com")
  #expect(assistants[0].can == [.topic(.notes): .view, .trips: .edit])
  #expect(overview.count(.topic(.notes)) == 5 && overview.count(.trips) == 0)
}

@Test func readsAKindAndATimeOutOfTheWords() throws {
  let photos = Kind(id: "photos", icon: "photo", types: ["tupa.photo"], count: 3)
  let zone = try #require(TimeZone(identifier: "America/Los_Angeles"))
  let now = try Date("2026-12-24T20:00:00Z", strategy: .iso8601)
  func read(_ text: String, _ name: String = "Photos", _ locale: String = "en_US") -> Meaning? {
    meaning(
      of: text, kinds: [(photos, name)], locale: Locale(identifier: locale), now: now, zone: zone)
  }
  #expect(read("photo")?.says == ["Photos"])
  let june = try #require(read("Photos of June 2026"))
  #expect(june.says == ["Photos", "June 2026"] && june.also.types == ["tupa.photo"])
  #expect(june.also.during?.map(\.from) == ["2026-06-01T07:00:00Z"] && june.also.q == nil)
  #expect(read("kyoto photos 2025")?.also.q == "kyoto")
  #expect(read("june")?.also.during?.count == 64)
  #expect(read("Fotos im März", "Fotos", "de_DE")?.says == ["Fotos", "März"])
  #expect(read("2026年6月的照片", "照片", "zh_CN")?.also.q == nil)
  #expect(read("京都照片", "照片", "zh_CN")?.also.q == "京都")
  let lastYear = try #require(read("photos from last year")?.also.during?.first)
  #expect(lastYear.from == "2025-01-01T08:00:00Z")
  #expect(read("去年的照片", "照片", "zh_CN")?.also.during?.first == lastYear)
  #expect(read("这周的照片", "照片", "zh_CN")?.also.during?.count == 1)
  #expect(read("本周的照片", "照片", "zh_CN")?.also.during?.count == 1)
  #expect(read("photos last week")?.also.during?.count == 1)
  let day = read("photos 2026-06-20")?.also.during
  #expect(day?.count == 1 && day?.first?.from == "2026-06-20T07:00:00Z")
  #expect(read("照片 2026年6月20日", "照片", "zh_CN")?.also.during == day)
  #expect(read("photos June 20, 2026")?.also.during == day)
  let money = Kind(id: "money", icon: "coin", types: ["tupa.purchase"], count: 3)
  for text in ["expenses", "支出"] {
    #expect(meaning(of: text, kinds: [(money, "Money")], locale: .init(identifier: "en_US"))?.says == ["Money"])
  }
  for text in ["kyoto", "mar", "dinner with mia", "12", ""] { #expect(read(text) == nil) }
}

@Test func recoveryUsesLiveAnswersAndCopiesOnlyTheReport() async throws {
  let server = DataServer { path, method, _, body in
    if path == "me/server/recovery" && method == "GET" {
      return Data(#"{"backup":{"state":"stale","success":123},"drill":{"state":"unknown","success":null}}"#.utf8)
    }
    guard path == "me/server/check", method == "POST", body != nil else { throw DataFailure.invalid }
    return Data(#"{"checkedAt":456,"database":true,"storage":true,"sampled":2,"failed":1,"services":[],"unexpected":"secret"}"#.utf8)
  }
  let jobs = try await server.recovery()
  let report = try await server.checkStorage()
  #expect(jobs.backup.success == 123 && report.failed == 1)
  #expect(!report.text(jobs: jobs).contains("secret"))
}
