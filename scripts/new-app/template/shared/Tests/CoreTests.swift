import Testing
import TupaRecords
import TupaTime

@testable import SampleCore

/// The same cases as `src/core/core.test.ts`, so both apps treat an item the same way.
@MainActor struct CoreTests {
  let store = RecordStore()
  var items: [Item] { Item.all(in: store.records) }
  func add(_ title: String, _ day: Day) throws {
    var input = ItemInput()
    (input.title, input.day) = (title, day)
    try store.saveItem(input)
  }

  @Test func addsEditsDeletesAndBringsBack() throws {
    try add(" Walk ", "2026-12-21")
    try add("Read", "2026-12-22")
    #expect(Item.byDay(items).map(\.day) == ["2026-12-22", "2026-12-21"])

    let walk = items[1]
    #expect(walk.title == "Walk")
    var input = ItemInput(walk)
    input.title = "Long walk"
    try store.saveItem(input, before: walk)
    try store.removeItem(walk)
    #expect(items.map(\.title) == ["Read"])
    try store.restoreItem(walk)
    #expect(items.map(\.title) == ["Read", "Long walk"])
    #expect(Set(store.records.map(\.zoneId)).count == 1)
  }

  @Test(arguments: ["en", "zh-Hans"]) func opensWithSamples(language: String) throws {
    try store.addSamples(language: language)
    #expect(items.map(\.isSample) == [true, true, true, true])
    #expect(Item.byDay(items).first?.items.count == 2)
    #expect(items.first?.day == .today)
  }

  @Test func readsTextsAndTypes() throws {
    let t = try messages(language: "en")
    #expect(t.pieces("home.count", ["count": 2]) == [.tag("b", "2 items"), .text(" today.")])
    let types = try recordTypes()
    #expect(types[directory] != nil && types[itemType]?["title"] == "title")
  }
}
