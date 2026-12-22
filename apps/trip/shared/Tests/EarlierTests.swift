import Foundation
import Testing
import TupaRecords

@testable import TripCore

#if canImport(SQLite3)
  import SQLite3
#endif

/// `earlier.json` holds documents that the code of the first Trip wrote.
@MainActor struct EarlierTests {
  let documents: [String: Data]
  let store = RecordStore()

  init() throws {
    let file = URL(filePath: #filePath).deletingLastPathComponent().appending(path: "earlier.json")
    documents = try JSONDecoder().decode([String: JSON].self, from: Data(contentsOf: file))
      .mapValues { try JSONEncoder().encode($0) }
  }

  func plan(_ title: String) throws -> TripPlan {
    let trip = try #require(Trip.all(in: store.records).first { $0.title == title })
    return try #require(TripPlan(trip.id, in: store.records))
  }

  @Test func bringsEveryTripOnce() async throws {
    let library = EarlierLibrary(documents.merging(["broken": Data("{}".utf8)]) { $1 })
    #expect(library.trips.count == 3)
    #expect(library.unreadable == 1)
    #expect(try await store.bring(library) == 3)
    #expect(try await store.bring(library) == 0)
    #expect(store.missing(from: library).isEmpty)
    #expect(Trip.all(in: store.records).count == 3)
  }

  @Test func keepsPlansAndIdeas() async throws {
    try await store.bring(EarlierLibrary(documents))
    let plan = try plan("春の日本 🌸 Tokyo & Kyoto")
    #expect(plan.details.startDay == "2027-03-27")
    #expect(plan.details.endDay == "2027-03-31")
    #expect(plan.timeZone.identifier == "Asia/Tokyo")
    // The person who used the first Trip comes first.
    #expect(plan.people.map(\.name) == ["Alex", "Sam", "小林 さくら"])
    let stops = plan.days.flatMap(\.stops)
    #expect(stops.count == 17)
    let flight = try #require(stops.first)
    #expect(flight.kind == .flight)
    #expect(flight.start.clock(in: flight.timeZone) == "09:40")
    #expect(flight.end?.clock(in: flight.timeZone) == "13:35")
    #expect(flight.place == "PVG → HND")
    #expect(flight.notes == nil)
    let booking = try #require(flight.record.payload["itineraryV1"])
    #expect(booking["carrier"] == "ANA")
    #expect(booking["price"] == ["minor": 238_000, "currency": "CNY"])
    let hotel = try #require(stops.first { $0.title == "Hotel Gracery Shinjuku" })
    #expect(hotel.record.payload["itineraryV1"]?["room"] == "Standard Twin")
    #expect(
      store.records.filter { $0.zoneId == plan.zoneId && $0.type == "tupa.participant" }
        .sorted { $0.id < $1.id }.map { $0.payload["emoji"] } == ["🦊", "🐧", "🐳"])
    #expect(flight.details.number == "NH 920")
    #expect(flight.details.seat == "23A")
    #expect(flight.details.status == .booked)
    #expect(flight.details.confirmation == "K7Q2XZ")
    #expect(flight.details.people?.map(plan.trip.name(of:)) == ["Sam"])
    #expect(stops.first { $0.title == "Hotel Gracery Shinjuku" }?.kind == .stay)
    #expect(plan.ideas.count == 4)
    #expect(plan.ideas.contains { $0.name == "Nishiki Market" && $0.kind == .meal })
  }

  @Test func keepsEveryBalance() async throws {
    try await store.bring(EarlierLibrary(documents))
    let plan = try plan("春の日本 🌸 Tokyo & Kyoto")
    var net: [String: Int] = [:]
    for debt in plan.owed {
      net["\(plan.trip.name(of: debt.from)) \(debt.currency)", default: 0] -= debt.minor
      net["\(plan.trip.name(of: debt.to)) \(debt.currency)", default: 0] += debt.minor
    }
    // What the ledger of the first Trip showed for the same documents.
    #expect(
      net.filter { $0.value != 0 } == [
        "Sam JPY": 840, "Alex JPY": -11_720, "小林 さくら JPY": 10_880,
        "Sam USD": 501, "Alex USD": -300, "小林 さくら USD": -201,
        "Alex EUR": 700, "小林 さくら EUR": -700,
      ])
    // 21,320 was paid back and 19,320 of it was owed directly. Only the rest adds to the spending.
    #expect(plan.repayments.reduce(0) { $0 + $1.minor } == 19_320)
    #expect(plan.spent.first { $0.currency == "JPY" }?.minor == 74_000)
  }

  @Test func keepsTheCurrencyToSettleInAndTypedRates() async throws {
    var changed = documents
    let profile = "00000000-0000-7000-8000-000000000001"
    changed[profile] = Data(#"{"name": "alex", "settleCurrency": "EUR"}"#.utf8)
    for (id, data) in documents where id != profile {
      var trip = try JSONDecoder().decode(Payload.self, from: data)
      switch trip["title"]?.string {
      case "San Diego with the kids": trip["settleCurrency"] = ""
      case "": break
      default:
        trip["settleCurrency"] = "USD"
        func rate(_ value: Double, _ source: JSON) -> JSON {
          ["rate": .double(value), "date": "2027-03-27", "source": source]
        }
        trip["rates"] = [
          "JPY-USD-2027-03-28": rate(0.25, "Manual"), "JPY-USD-2027-03-27": rate(0.5, "Manual"),
          "EUR-USD-2027-03-28": rate(1.5, "ECB · Frankfurter"),
          "CNY-EUR-2027-03-28": rate(0.125, "Manual"),
        ]
      }
      changed[id] = try JSONEncoder().encode(trip)
    }
    try await store.bring(EarlierLibrary(changed))
    func money(_ title: String) throws -> [JSON?] {
      let details = try plan(title).trip.record.payload["tripV1"]
      return [details?["settleCurrency"], details?["rates"]]
    }
    #expect(try money("春の日本 🌸 Tokyo & Kyoto") == ["USD", ["JPY": .double(0.25)]])
    #expect(try money("San Diego with the kids") == [nil, nil])
    #expect(try money("Marrakesh") == ["EUR", nil])
  }

  @Test func keepsCoversAndFaces() async throws {
    var changed = documents
    for (id, data) in documents {
      var trip = try JSONDecoder().decode(Payload.self, from: data)
      if trip["title"] == "San Diego with the kids" {
        trip["unsplash"] = [
          "id": "abc", "url": "https://images.unsplash.com/photo-1?ixid=x&w=1080",
          "author": "Ann", "profile": "https://unsplash.com/@ann",
          "page": "https://unsplash.com/photos/abc", "thumb": "https://images.unsplash.com/t",
        ]
      } else if trip["cover"] != nil, case .array(var travelers)? = trip["travelers"],
        case .object(var sam) = travelers[0]
      {
        sam["photo"] = .string(Data([4, 5]).base64EncodedString())
        travelers[0] = .object(sam)
        // Not a picture.
        if case .object(var third) = travelers[2] {
          third["photo"] = .string(Data([0]).base64EncodedString())
          travelers[2] = .object(third)
        }
        trip["travelers"] = .array(travelers)
      }
      changed[id] = try JSONEncoder().encode(trip)
    }
    let count = try await store.bring(EarlierLibrary(changed)) { data, longest in
      data == Data([0])
        ? nil
        : EarlierPicture(
          file: data + [UInt8(longest / 100)],
          cover: TripCover(width: 1200, height: 800, color: "#26404c"))
    }
    #expect(count == 3)
    let japan = try plan("春の日本 🌸 Tokyo & Kyoto").trip
    #expect(japan.cover == TripCover(width: 1200, height: 800, color: "#26404c"))
    #expect(japan.photo == nil)
    #expect(await store.file(try #require(japan.assetId), in: japan.zoneId) == Data([1, 2, 3, 24]))
    let sam = try #require(japan.people.first { $0.name == "Sam" })
    #expect(await store.file(try #require(sam.assetId), in: japan.zoneId) == Data([4, 5, 3]))
    #expect(sam.emoji == nil)
    let third = try #require(japan.people.last)
    #expect(third.assetId == nil && third.emoji == "🐳")
    let coast = try plan("San Diego with the kids").trip
    #expect(coast.assetId == nil && coast.cover == nil)
    #expect(coast.photo?.author == "Ann")
  }

  @Test func bringsATripOnceWhenAskedTwice() async throws {
    let library = EarlierLibrary(documents)
    async let first = store.bring(library)
    async let second = store.bring(library)
    #expect(try await first + second == 3)
    #expect(Trip.all(in: store.records).count == 3)
  }

  @Test func undatedTripTakesTheNameOfItsCity() async throws {
    try await store.bring(EarlierLibrary(documents))
    let plan = try plan("Marrakesh")
    #expect(plan.phase == .undated)
    #expect(plan.trip.destinations.map(\.name) == ["Marrakesh"])
  }

  #if canImport(SQLite3)
    @Test func readsTheFile() throws {
      let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      defer { try? FileManager.default.removeItem(at: folder) }
      #expect(try EarlierLibrary.read(in: folder) == nil)
      var database: OpaquePointer?
      defer { sqlite3_close(database) }
      #expect(sqlite3_open(folder.appending(path: "Trip.sqlite").path, &database) == SQLITE_OK)
      // The first Trip may have left its latest edits in the write-ahead log.
      let setup = """
        PRAGMA journal_mode=WAL;
        CREATE TABLE records(
          id TEXT PRIMARY KEY, zoneId TEXT NOT NULL, updatedAt INTEGER NOT NULL,
          updatedBy TEXT NOT NULL, deleted INTEGER NOT NULL, schemaVersion INTEGER NOT NULL,
          payload BLOB NOT NULL);
        """
      #expect(sqlite3_exec(database, setup, nil, nil, nil) == SQLITE_OK)
      for (index, entry) in documents.enumerated() {
        let blob = entry.value.map { String(format: "%02x", $0) }.joined()
        let insert = "INSERT INTO records VALUES('\(entry.key)','z',\(index),'d',0,1,x'\(blob)')"
        #expect(sqlite3_exec(database, insert, nil, nil, nil) == SQLITE_OK)
      }
      let deleted = "INSERT INTO records VALUES('gone','z',9,'d',1,1,x'7b7d')"
      #expect(sqlite3_exec(database, deleted, nil, nil, nil) == SQLITE_OK)
      let library = try #require(try EarlierLibrary.read(in: folder))
      #expect(library.trips.count == 3)
      #expect(library.unreadable == 0)
      #expect(library.name == "alex")
    }
  #endif
}
