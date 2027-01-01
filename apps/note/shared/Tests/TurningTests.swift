import Testing

@testable import NoteCore

/// The note with the cursor behind a word, or with everything from it to another one chosen.
private func open(_ text: String, _ first: String, _ last: String? = nil) -> Writing {
  let lines = Page(text).lines
  let from = lines.firstIndex { $0.words.contains(first) }!
  let to = lines.firstIndex { $0.words.contains(last ?? first) }!
  let end = Spot(to, lines[to].length)
  return Writing(lines, last == nil ? end : Spot(from, 0), end)
}
private func turn(_ writing: Writing, _ item: MenuItem) -> Writing {
  var next = writing
  next.become(item)
  return next
}

/// The same cases as in `blocks.test.ts` of the web app.
struct TurningTests {
  @Test(arguments: [
    (MenuItem.heading1, "# b"), (.heading3, "### b"), (.list, "- b"), (.numbers, "1. b"),
    (.tasks, "- [ ] b"), (.quote, "> b"), (.callout, "> [!NOTE]\n> b"), (.fold, "> [!FOLD]- b"),
    (.code, "```\nb\n```"),
  ])
  func turnsAndTurnsBack(item: MenuItem, own: String) {
    let there = turn(open("a\n\nb\n\nc", "b"), item)
    #expect(Writer.write(there.lines) == "a\n\n\(own)\n\nc")
    #expect(there.item == item)
    #expect(Writer.write(turn(there, .text).lines) == "a\n\nb\n\nc")
  }
  @Test(arguments: [
    ("- a\n- b\n- c", MenuItem.heading2, "b", nil as String?, "- a\n\n## b\n\n- c"),
    ("- a\n- b\n- c", .tasks, "b", nil, "- a\n\n- [ ] b\n\n- c"),
    ("- a\n- b\n- c", .tasks, "a", "c", "- [ ] a\n- [ ] b\n- [ ] c"),
    ("- a\n\n- [ ] b\n\n- c", .list, "b", nil, "- a\n- b\n- c"),
    ("- a\n  - b", .text, "b", nil, "- a\n\nb"),
    ("- a\n  - b", .text, "a", nil, "a\n\n- b"),
    ("a\n\nb\n\nc", .numbers, "a", "c", "1. a\n2. b\n3. c"),
    ("a\n\nb\n\nc", .fold, "a", "c", "> [!FOLD]- a\n>\n> b\n>\n> c"),
    ("a\n\nb", .code, "a", "b", "```\na\nb\n```"),
    ("```\na\nb\n```", .tasks, "b", nil, "- [ ] a\n- [ ] b"),
    ("> a\n>\n> b", .callout, "a", nil, "> [!NOTE]\n> a\n>\n> b"),
    ("> [!TIP]\n> a", .quote, "a", nil, "> a"),
    ("> [!TIP]\n> a", .heading2, "a", nil, "> [!TIP]\n>\n> ## a"),
    ("> [!TIP]\n>\n> ## a", .text, "a", nil, "> [!TIP]\n> a"),
    ("> [!FOLD]- a\n>\n> b", .heading1, "a", nil, "# a\n\nb"),
    ("> [!FOLD]- a\n>\n> b", .tasks, "b", nil, "> [!FOLD]- a\n>\n> - [ ] b"),
    ("## a **b**", .fold, "a", nil, "> [!FOLD]- a **b**"),
    ("> a\n>\n> b\n>\n> c", .text, "b", nil, "> a\n\nb\n\n> c"),
  ])
  func turns(text: String, item: MenuItem, first: String, last: String?, own: String) {
    #expect(Writer.write(turn(open(text, first, last), item).lines) == own)
  }
  @Test(arguments: [MenuItem.text, .heading1, .callout, .code])
  func leavesNoEmptyLineOfAFold(item: MenuItem) {
    let fold = turn(open("a\n\nb\n\nc", "b"), .fold)
    #expect(fold.lines.count == 4)
    #expect(turn(fold, item).lines.count == 3)
  }
  @Test func leavesTablesAndHalfFolds() {
    var table = Writing(Page("| a |\n| --- |\n| b |").lines)
    #expect(!table.canBecome)
    table.become(.heading1)
    #expect(table.lines[0].isBlock)
    #expect(!open("a\n\n> [!FOLD]- b\n>\n> c", "a", "c").canBecome)
  }
  @Test func findsAndChangesLinks() {
    var page = Writing(Page("See [the **old** site](https://a.example/x) now").lines, Spot(0, 6))
    let link = page.linkHere!
    #expect((link.start.at, link.end.at) == (4, 16) && link.address == "https://a.example/x")
    page.link("https://b.example", from: link.start, to: link.end)
    #expect(Writer.write(page.lines).contains("](https://b.example)") && page.start.at == 16)
    page.link(nil, from: link.start, to: link.end)
    #expect(Writer.write(page.lines) == "See the **old** site now")
    #expect(page.linkHere == nil)
  }
  @Test func readsAddresses() {
    #expect(address(from: " example.com/a ") == "https://example.com/a")
    #expect(address(from: "localhost:3000") == "https://localhost:3000")
    #expect(address(from: "a@b.example") == "mailto:a@b.example")
    #expect(address(from: "javascript:alert(1)") == nil && address(from: "two words") == nil)
    #expect(address(from: "tupa") == nil && address(from: "tel:+1555") == "tel:+1555")
    #expect(short("https://www.example.com/") == "example.com")
  }
}
