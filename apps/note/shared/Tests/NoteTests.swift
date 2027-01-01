import Foundation
import Testing
import TupaRecords
import TupaTime

@testable import NoteCore

private let zone = "01890000-0000-7000-8000-000000000001"
private let id = "01890000-0000-7000-8000-000000000002"
private let trip = Ref(type: tripType, zoneId: zone, id: id)
private let kyoto = Writer.link("Kyoto", trip)

/// The same cases as in `src/core`.
@MainActor struct NoteTests {
  let store = RecordStore()
  var library: Library { Library(store.records) }
  var notes: [Note] { library.notes }
  func add(_ title: String, _ content: String = "", days: Double = 0) throws -> String {
    try store.saveNote(
      nil, Draft(title: title, content: content), now: .now.addingTimeInterval(-days * 86_400))
  }

  @Test func isNamedByItsFirstWords() throws {
    let note = try add("", "# Milk\n\nand **bread**")
    #expect(notes[0].title == "Milk" && !notes[0].named)
    try store.saveNote(note, Draft(content: "Butter"))
    #expect(notes[0].title == "Butter" && !notes[0].named)
    try store.saveNote(note, Draft(title: " Shopping ", content: "Butter"))
    #expect(notes[0].title == "Shopping" && notes[0].named)
    #expect(store.records[0].payload["untitled"] == nil)
  }
  @Test func cutsALongLine() {
    #expect(firstWords("one two three four five six seven", longest: 22) == "one two three four")
    #expect(firstWords("一二三四五六七八九十一二三四五六七八九十一二三四五", longest: 22).count == 22)
    #expect(firstWords("- [ ] \(kyoto) soon") == "Kyoto soon")
    #expect(firstWords("---\n\n**A** *b* `c` 3 * 4") == "A b c 3 * 4")
    #expect(firstWords("> [!FOLD]- What I packed\n>\n> Socks") == "What I packed")
  }
  @Test func keepsWhatAnotherAppWrote() throws {
    let id = try store.write(
      store.home!,
      [.create(type: noteType, ["title": "A", "content": "b", "tags": ["x"], "mood": 3])])[0]
    try store.saveNote(id, Draft(title: "A", content: "c"))
    #expect(store.records[0].payload["tags"] == ["x"] && store.records[0].payload["mood"] == 3)
  }
  @Test func comesBack() throws {
    let note = try add("A")
    try store.removeNote(note)
    #expect(notes.isEmpty)
    try store.restoreNote(note)
    #expect(notes.count == 1)
  }
  @Test func aStarIsNoChange() throws {
    let note = try add("A", days: 9)
    let before = notes[0].changed
    try store.setStar(note, true)
    #expect(notes[0].star && notes[0].changed == before)
    try store.setStar(note, false)
    #expect(!notes[0].star)
  }

  @Test func findsWords() throws {
    _ = try add("Packing", "\(kyoto)\n\n- [ ] Socks\n- [x] Pass\n\n```\n- [ ] no box\n```")
    _ = try add("Soup", "Lentils")
    func find(_ q: String) -> [String] { findNotes(notes, q) { $0 == id ? "京都" : nil }.map(\.title) }
    #expect(find("kyoto socks") == ["Packing"])
    #expect(find("京都") == ["Packing"])
    #expect(find("tupa.trip").isEmpty)
    #expect(find("LENTIL") == ["Soup"])
    #expect(notes.first { $0.title == "Packing" }?.open == 1)
  }
  @Test func groups() throws {
    for days in [800.0, 20, 2] { _ = try add("\(days)", days: days) }
    try store.setStar(add("star", days: 500), true)
    let groups = groupNotes(notes, today: .today)
    #expect(groups.map(\.id).first == "first" && groups.count == 2)
    #expect(groups[0].notes.map(\.title) == ["star", "2.0", "20.0"])
  }

  @Test(arguments: ["en", "zh-Hans"]) func samplesStandAlone(_ language: String) throws {
    try store.addSamples(language: language)
    #expect(notes.count > 8)
    for note in notes {
      #expect(!note.content.contains("{{") && !note.content.contains("[]"))
      #expect(!plain(note.content).contains("tupa:"))
      #expect(!Page(note.content).lines.contains { $0.kind == .raw })
      #expect(Writer.write(Page(note.content).lines) == note.content)
    }
  }
  @Test func bringsTheNearTripToTheFront() throws {
    try store.addSamples(language: "en")
    let near = try #require(nearTrip(notes, library.trips))
    #expect(near.trip.title == "Seven days in Kyoto")
    #expect(near.notes.map(\.title) == ["Before we fly home", "Words that open doors"])
    #expect(nearTrip(notes, library.trips, now: .now.addingTimeInterval(400 * 86_400)) == nil)
    #expect(mentions(notes, of: near.trip.id).count == 2)
  }

  @Test func tellsThingsApart() throws {
    func thing(_ type: String, _ payload: Payload) throws -> Thing {
      let id = try store.write(store.home!, [.create(type: type, payload)])[0]
      return try #require(library.things[id])
    }
    let book = try thing("tupa.book", ["title": "Kitchen", "author": "Banana"])
    #expect(book.kind == .book && book.title == "Kitchen" && book.facts == [.words("Banana")])
    let photo = try thing(
      photoType, ["title": "IMG_1.HEIC", "takenAt": "2026-05-01T10:00:00+02:00"])
    #expect(photo.title == "" && photo.facts == [.days("2026-05-01", nil)])
    let herb = try thing(
      "app.herbs.plant", ["name": "Basil", "spot": "Kitchen window", "everyDays": 2])
    #expect(herb.kind == .other && herb.title == "Basil")
    #expect(herb.facts == [.words("Kitchen window")])
    let mark = try thing("tupa.bookmark", ["title": "Tides", "url": "https://www.example.com/a"])
    #expect(mark.facts == [.words("example.com")])
    let words = try Formats(language: "en").searchWords
    #expect(findThings([book, mark], "bana", wordsOf: words) == [book])
    #expect(findThings([photo, mark], "may 2026", wordsOf: words) == [photo])
  }

  // MARK: Boxes

  private let boxed = "- [ ] Pack\n```\n- [ ] code\n```\n> - [x] Send **cards**\n* [ ] Ask"
  @Test func ticks() throws {
    _ = try add("A", boxed)
    #expect(notes[0].items.map(\.words) == ["Pack", "Send cards", "Ask"])
    #expect(notes[0].items.map(\.done) == [false, true, false])
    #expect(tick(boxed, 2, true) == boxed.replacing("[ ] Ask", with: "[x] Ask"))
    #expect(tick(tick(boxed, 0, true), 0, false) == boxed)
    #expect(tick(boxed, 9, true) == boxed)
  }
  @Test func letsOldTripsRest() throws {
    func trip(_ from: Int, _ to: Int) throws -> String {
      let made = try store.createZone(
        "Trip",
        header: NewRecord(
          type: tripType,
          payload: [
            "title": "T",
            "tripV1": [
              "startDay": .string(Day.today.adding(from)), "endDay": .string(Day.today.adding(to)),
            ],
          ]))
      return Writer.link("T", Ref(type: tripType, zoneId: made.zoneId, id: made.id))
    }
    _ = try add("over", trip(-50, -40), days: 1)
    _ = try add("ahead", trip(5, 9), days: 90)
    _ = try add("fresh", days: 2)
    _ = try add("old", days: 90)
    try store.setStar(add("kept", days: 91), true)
    #expect(currentNotes(notes, library.trips).map(\.title) == ["fresh", "ahead", "kept"])
  }
  @Test func rescuesLostWords() async throws {
    let note = try add("House", "first, corrected")
    let lost = Draft(title: "House", content: "first\n\nten lines from the train")
    #expect(try await rescue(store, [note: lost]) { _, _ in true } == 0)
    #expect(try await rescue(store, [note: lost]) { _, _ in false } == 1)
    #expect(Set(notes.map(\.content)) == [lost.content, "first, corrected"])
  }

  // MARK: Versions and sending

  @Test func keepsTheLastWordsOfEachTime() {
    func at(_ minutes: Int, _ content: String) -> Version {
      Version(
        id: minutes, time: Date(timeIntervalSince1970: Double(minutes) * 60),
        draft: Draft(content: content))
    }
    let some = versions(of: [at(100, "all gone"), at(30, "a b c"), at(29, "a b"), at(28, "a")])
    #expect(some.map(\.draft.content) == ["all gone", "a b c"])
    #expect(versions(of: (0...120).map { at(200 - $0, "\($0)") }).map(\.draft.content) == ["0", "60", "120"])
    #expect(versions(of: [at(90, "a"), at(60, "a"), at(10, "")]).count == 1)
  }
  @Test func sendsWords() {
    let content =
      "\(kyoto)\n\nWe go to \(kyoto) **soon**.\n\n- [x] Passport\n- [ ] Socks\n  - two pairs\n\n| Day | Costs |\n| --- | --- |\n| Monday | 12 |"
    let draft = Draft(title: "Packing", content: content)
    let words = message(draft) { _, _ in "Seven days in Kyoto" }
    #expect(
      words == [
        "Packing", "Seven days in Kyoto", "We go to Seven days in Kyoto soon.",
        "☑ Passport\n☐ Socks\n   • two pairs", "Day  |  Costs\nMonday  |  12",
      ].joined(separator: "\n\n"))
    let file = markdown(draft) { $1 }
    #expect(file.hasPrefix("# Packing\n\nKyoto\n\nWe go to Kyoto **soon"))
    #expect(!(file + words).contains("tupa:") && !(file + words).contains("0189"))
    #expect(message(Draft(content: "One\n\n\(kyoto)\n\nTwo")) { _, _ in "" } == "One\n\nTwo")
    #expect(fileName("  A/B: \"Trip\"\n..") == "A B Trip ..")
    #expect(fileName("../..") == "")
    #expect(fileName("京都 / 打包") == "京都 打包")
  }

  // MARK: Bringing in

  @Test func readsOtherApps() {
    func read(_ name: String, _ text: String) -> [String] {
      let one = Brought(name: name, text: text)
      return [one.title, one.content] + one.tags
    }
    #expect(read("Untitled.md", "# Pancakes\n\nMilk") == ["Pancakes", "Milk"])
    #expect(read("Boiler.txt", "\u{FEFF}Turn right\r\nthen wait") == ["Boiler", "Turn right\nthen wait"])
    #expect(read("Trip 0123456789abcdef0123456789abcdef.md", "x") == ["Trip", "x"])
    #expect(
      read("a.md", "---\ntitle: \"Garden\"\ntags: [home, \"green\"]\n---\n# Garden\n\nFig")
        == ["Garden", "Fig", "home", "green"])
    #expect(read("a.md", "---\ntags:\n  - one\n  - two\ndate: 2025\n---\nx") == ["a", "x", "one", "two"])
    #expect(read("a.md", "---\nHello\n---\nx") == ["a", "---\nHello\n---\nx"])
    #expect(
      pictures(in: "![A](img/my%20cat.png \"Cat\") and ![[dog.jpg|300]]") == ["my cat.png", "dog.jpg"])
  }
  @Test func bringsNotesOnce() async throws {
    let changed = Date(timeIntervalSince1970: 1_714_989_600)
    func file(_ name: String, _ text: String) -> BroughtFile {
      BroughtFile(name: name, data: Data(text.utf8), changed: changed)
    }
    let files = [
      file("cat.md", "# Cat\n\nHere ![](cat.png) she is\n\n![](gone.png)"), file("cat.png", "x"),
      file("List.txt", "Milk"),
    ]
    let photo = Ref(type: photoType, zoneId: zone, id: id)
    #expect(await store.bring(files) { _ in photo }.ids.count == 2)
    let cat = try #require(notes.first { $0.title == "Cat" })
    #expect(cat.content == "Here\n\n[…](\(photo.address))\n\nshe is\n\n![](gone.png)")
    #expect(cat.date == changed && cat.refs == [photo])
    #expect(await store.bring(files) { _ in photo } == BroughtNotes(known: 2))
  }
}
