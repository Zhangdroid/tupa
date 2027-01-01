import Testing

@testable import NoteCore

private func lines(_ content: String) -> [Line] { Page(content).lines }

struct EditingTests {
  @Test func leavesWhatNobodyTouched() {
    let odd = "* one\n* two\n\nTitle\n=====\n\n![x](y.png)\n\n1. a\n   > quote"
    let page = Page(odd)
    #expect(page.write(page.lines) == odd)
    var now = page.lines
    now[0].runs = [Run("uno")]
    #expect(page.write(now) == "- uno\n- two\n\nTitle\n=====\n\n![x](y.png)\n\n1. a\n   > quote")
  }
  @Test func writesCalloutsAndFolds() {
    let page = "> [!NOTE]\n> Ask **first**\n>\n> - a\n\n> [!FOLD]- More *here*\n>\n> [Kyoto](tupa:tupa.trip/01890000-0000-7000-8000-000000000001/01890000-0000-7000-8000-000000000002)\n>\n> - [ ] b\n\n> Said"
    let some = lines(page)
    #expect(some.map(\.boxes.count) == [1, 1, 1, 1, 1, 1])
    #expect(some[2].kind == .title && some[3].isCard && some[4].kind == .task(false))
    #expect(Writer.write(some) == page)
    #expect(lines("> [!tip]\n> a")[0].boxes[0].kind == .callout("TIP"))
    #expect(Writer.write(lines("> [!faq]+ Why\n> a")) == "> [!FAQ]- Why\n>\n> a")
    #expect(Writer.write(lines("> [!FOLD]-")) == "> [!FOLD]-")
  }
  @Test func goesOnWithALine() {
    #expect(lines("- [x] a")[0].next() == Line(.task(false)))
    #expect(lines("4. a")[0].next() == Line(.number(5)))
    #expect(Line(.point).next() == nil)
    #expect(lines("# a")[0].next() == Line())
    #expect(Line(.point, level: 1).less() == Line(.point))
    #expect(Line(.point).less() == Line())
    #expect(Line().less() == nil)
    let quote = Line(boxes: [Box(id: 1, .quote)])
    #expect(quote.next() == nil && quote.less() == Line())
  }
  @Test func takesFormsWhileTyping() {
    #expect(form(for: "-", before: .text) == .point)
    #expect(form(for: "[]", before: .point) == .task(false))
    #expect(form(for: "3.", before: .text) == .number(3))
    #expect(form(for: "##", before: .text) == .heading(2))
    #expect(form(for: "-", before: .point) == nil && form(for: "####", before: .text) == nil)
  }
  @Test func countsOn() {
    let some = [Line(.number(3)), Line(.number(9)), Line(.number(1), level: 1), Line(.number(1)), Line(), Line(.number(1))]
    #expect(numbered(some).map(\.kind) == [.number(3), .number(4), .number(1), .number(5), .text, .number(1)])
  }
  @Test func movesWithWhatHangsOnIt() throws {
    let some = lines("Text\n\n1. a\n   - x\n2. b\n3. c\n\n> [!FOLD]- F\n>\n> in")
    let down = try #require(moved(some, at: 1, by: 1))
    #expect(down.lines.map(\.words) == ["Text", "b", "a", "x", "c", "F", "in"] && down.index == 2)
    #expect(down.lines[1].kind == .number(1) && down.lines[2].kind == .number(2))
    let up = try #require(moved(down.lines, at: 2, by: -1))
    #expect(up.lines == some && up.index == 1)
    #expect(moved(some, at: 1, by: -1) == nil && moved(some, at: 4, by: 1) == nil)
    #expect(moved(some, at: 2, by: -1) == nil)
    let fold = try #require(moved(some, at: 5, by: -1))
    #expect(fold.lines.map(\.words) == ["Text", "a", "x", "b", "F", "in", "c"])
  }
}
extension Line {
  fileprivate var isCard: Bool { if case .card = kind { true } else { false } }
}

struct MenuTests {
  @Test func findsItems() {
    let names: [MenuItem: String] = [.table: "Tabelle", .tasks: "Liste zum Abhaken", .list: "Liste"]
    func find(_ q: String) -> [MenuItem] { MenuItem.found(q) { names[$0] ?? "" } }
    #expect(find("").count == MenuItem.allCases.count)
    #expect(find("tab") == [.table])
    #expect(find("liste") == [.list, .tasks])
    #expect(find("h2") == [.heading2])
    #expect(find("zzz").isEmpty)
  }
  /// The same as in the tests of the web app.
  @Test func knowsWhenASlashIsMeant() {
    #expect(MenuQuery.sign("/", after: "") == "/" && MenuQuery.sign("/", after: "Milk ") == "/")
    #expect(MenuQuery.sign("、", after: "") == "/" && MenuQuery.sign("、", after: "牛奶") == nil)
    #expect(MenuQuery.sign("/", after: "and") == nil && MenuQuery.sign("/", after: "1") == nil)
    #expect(MenuQuery.sign("/", after: "https:") == nil && MenuQuery.sign("/", after: "和") == nil)
    #expect(MenuQuery.sign("@", after: "和") == "@" && MenuQuery.sign("@", after: "mia") == nil)
    #expect(MenuQuery(typed: "/to do")?.words == "to do" && MenuQuery(typed: "/ b") == nil)
    #expect(MenuQuery(typed: "、标题") == MenuQuery(sign: "/", words: "标题"))
  }
}
