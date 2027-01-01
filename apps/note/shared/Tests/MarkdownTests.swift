import Foundation
import Testing

@testable import NoteCore

/// What the web app makes of the same Markdown.
private struct Case: Decodable {
  struct Piece: Decodable, Hashable {
    var text: String
    var style: String
    var link: String?
    var record: String?
  }
  struct Row: Decodable, Hashable {
    var kind: String
    var level: Int?
    var quotes: Int?
    var runs: [Piece]
    var language: String?
    var rows: [[[Piece]]]?
    var sides: [String]?
  }
  let markdown: String
  let lines: [Row]
  let written: String
}

private func pieces(_ runs: [Run]) -> [Case.Piece] {
  runs.map { run in
    let styles: [(Style, String)] = [
      (.bold, "bold"), (.italic, "italic"), (.strike, "strike"), (.code, "code"),
    ]
    return Case.Piece(
      text: run.text,
      style: styles.filter { run.style.contains($0.0) }.map(\.1).joined(separator: " "),
      link: run.link?.removingPercentEncoding, record: run.record?.address)
  }
}
private func row(_ line: Line) -> Case.Row {
  var row = Case.Row(
    kind: "", level: line.level == 0 ? nil : line.level,
    quotes: line.boxes.isEmpty ? nil : line.boxes.count, runs: pieces(line.runs))
  switch line.kind {
  case .text: row.kind = "text"
  case .heading(let size): row.kind = "heading\(size)"
  case .point: row.kind = "point"
  case .number(let number): row.kind = "number\(number)"
  case .task(let done): row.kind = done ? "done" : "open"
  case .title: row.kind = "title"
  case .code(let language): (row.kind, row.language) = ("code", language)
  case .rule: row.kind = "rule"
  case .card(let ref):
    row.kind = "card"
    row.runs = [.init(text: line.words, style: "", record: ref.address)]
  case .table(let table):
    row.kind = "table"
    row.runs = []
    row.rows = table.rows.map { $0.map(pieces) }
    row.sides = table.sides.map { $0?.rawValue ?? "" }
  case .raw: row.kind = "raw"
  }
  return row
}

struct MarkdownTests {
  /// Differences are fine only where this app says that it does not know a form, and leaves it alone.
  private func compare(_ cases: [Case], unknown most: Int) {
    var unknown = 0
    for one in cases {
      let lines = Page(one.markdown).lines
      if lines.contains(where: { if case .raw = $0.kind { true } else { false } }) {
        unknown += 1
        continue
      }
      let web = one.lines.map { row in
        var row = row
        for index in row.runs.indices {
          row.runs[index].link = row.runs[index].link?.removingPercentEncoding
        }
        return row
      }
      #expect(lines.map(row) == web, "\(one.markdown.debugDescription)")
      // What this app writes has to say the same again.
      let again = Page(Writer.write(lines)).lines
      // Two lists of numbers below each other become one.
      #expect(again.map(row) == numbered(lines).map(row), "\(Writer.write(lines).debugDescription)")
    }
    #expect(unknown <= most)
  }
  @Test func readsLikeTheWeb() throws {
    let file = try #require(Bundle.module.url(forResource: "markdown", withExtension: "json"))
    compare(try JSONDecoder().decode([Case].self, from: Data(contentsOf: file)), unknown: 6)
  }
  /// Any other list of cases, such as random ones.
  @Test func readsMoreLikeTheWeb() throws {
    guard let path = ProcessInfo.processInfo.environment["NOTE_CASES"] else { return }
    let data = try Data(contentsOf: URL(filePath: path))
    compare(try JSONDecoder().decode([Case].self, from: data), unknown: 40)
  }
  /// The same as in the tests of the web app.
  @Test(arguments: [
    ("> [!NOTE]\n> Bring **cash**\n>\n> - and a map", nil),
    ("> [!TIP]\n>\n> - One\n> - Two", nil),
    ("> [!NOTE]", nil),
    ("> [!FOLD]- Day *one*\n>\n> Arrive\n>\n> - [ ] Tickets", nil),
    ("> [!FOLD]-", nil),
    ("> [!FOLD]- A\n>\n> > [!FOLD]- B\n> >\n> > C", nil),
    ("> [!note]- Title\n> a\n> b", "> [!NOTE]- Title\n>\n> a\n> b"),
    ("> [!FOLD]+ Title\n> - a", "> [!FOLD]- Title\n>\n> - a"),
    ("> [!Warning]\n>\n> a", "> [!WARNING]\n> a"),
    ("> [!tip] Title\n> a", "> [!TIP]\n> Title\n> a"),
    ("> \\[!NOTE\\]\n> a", "> \\[!NOTE\\]\n> a"),
  ] as [(String, String?)])
  func writesBoxesLikeTheWeb(_ text: String, _ own: String?) {
    #expect(Writer.write(Page(text).lines) == own ?? text)
  }
}
