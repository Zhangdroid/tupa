import Foundation

/// Writes the lines of a page as Markdown, the way the web app does.
enum Writer {
  static func write(_ lines: [Line]) -> String { join(blocks(lines, depth: 0)) }

  struct Block {
    enum Kind: Equatable { case points, tasks, numbers, other }
    let kind: Kind
    let text: String
  }

  /// The blocks of one place, such as the page or the inside of a quote.
  static func blocks(_ lines: [Line], depth: Int) -> [Block] {
    var result: [Block] = []
    var at = 0
    while at < lines.count {
      let line = lines[at]
      if line.boxes.count > depth {
        let box = line.boxes[depth]
        let inside = lines[at...].prefix { $0.boxes.count > depth && $0.boxes[depth].id == box.id }
        at += inside.count
        result.append(Block(kind: .other, text: quoted(Array(inside), box, depth: depth)))
      } else if line.isItem || line.level > 0 {
        let level = line.level
        let kind = listKind(line)
        var items: [Line] = []
        while at < lines.count, lines[at].boxes.count <= depth,
          lines[at].isItem || lines[at].level > 0
        {
          let next = lines[at]
          if next.level <= level, listKind(next) != kind { break }
          items.append(next)
          at += 1
        }
        result.append(Block(kind: kind, text: list(items, level: level)))
      } else {
        at += 1
        if let text = block(line) { result.append(Block(kind: .other, text: text)) }
      }
    }
    return result
  }
  private static func listKind(_ line: Line) -> Block.Kind {
    switch line.kind {
    case .point: .points
    case .task: .tasks
    case .number: .numbers
    // Words that have lost the point above them.
    default: .other
    }
  }

  /// Two lists of one kind would become one without more room between them.
  static func join(_ blocks: [Block], tight: Bool = false) -> String {
    var result = ""
    var before: Block?
    for block in blocks {
      if let before {
        let isTwin = block.kind != .other && block.kind == before.kind
        let isBelow = tight && block.kind != .other
        result += isTwin ? "\n\n\n" : isBelow ? "\n" : "\n\n"
      }
      result += block.text
      before = block
    }
    return result
  }

  private static func quoted(_ lines: [Line], _ box: Box, depth: Int) -> String {
    var rest = lines[...]
    var head: String?
    switch box.kind {
    case .quote: break
    case .callout(let word): head = "[!\(word)]"
    case .fold(let word):
      var title = ""
      if rest.first?.kind == .title, rest.first?.boxes.count == depth + 1 {
        title = inline(rest.removeFirst().runs.map { run in
          var run = run
          run.text = run.text.replacing("\n", with: " ")
          return run
        })
      }
      head = "[!\(word)]-" + (title.isEmpty ? "" : " " + title)
    }
    let isWords = rest.first?.kind == .text && rest.first?.boxes.count == depth + 1
    var body = join(blocks(Array(rest), depth: depth + 1))
    if let head {
      // Only words can follow the sign at once. Other forms would take it for a part of themselves.
      body = head + (body.isEmpty ? "" : (box.isFold || !isWords ? "\n\n" : "\n") + body)
    }
    return body.split(separator: "\n", omittingEmptySubsequences: false)
      .map { $0.isEmpty ? ">" : "> " + $0 }.joined(separator: "\n")
  }

  /// Points and what hangs on them.
  private static func list(_ lines: [Line], level: Int) -> String {
    var parts: [String] = []
    var at = 0
    let numbers = lines.compactMap { line -> Int? in
      if line.level <= level, case .number(let number) = line.kind { number } else { nil }
    }
    let width = String(numbers.max() ?? 1).count
    while at < lines.count {
      let line = lines[at]
      at += 1
      let below = lines[at...].prefix { $0.level > level }
      at += below.count
      let sign: String
      var indent = 2
      switch line.kind {
      case .task(let done): sign = done ? "- [x] " : "- [ ] "
      case .number(let number):
        let written = String(number)
        sign = String(repeating: " ", count: max(0, width - written.count)) + written + ". "
        indent = width + 2
      default: sign = "- "
      }
      let inside = below.map { line in
        var line = line
        line.level -= level + 1
        return line
      }
      let words = line.isProse ? paragraph(line.runs) : ""
      var blocks = blocks(Array(inside), depth: line.boxes.count)
      blocks.insert(Block(kind: .other, text: words), at: 0)
      let text = join(blocks, tight: true).split(separator: "\n", omittingEmptySubsequences: false)
      parts.append(
        text.enumerated().map { index, part in
          index == 0
            ? sign + part : part.isEmpty ? "" : String(repeating: " ", count: indent) + part
        }.joined(separator: "\n"))
    }
    return parts.joined(separator: "\n")
  }

  private static func block(_ line: Line) -> String? {
    switch line.kind {
    case .text, .point, .number, .task, .title:
      let text = paragraph(line.runs)
      return text.isEmpty ? nil : text
    case .heading(let size):
      let text = inline(line.runs.map { run in
        var run = run
        run.text = run.text.replacing("\n", with: " ")
        return run
      }).trimmingCharacters(in: .whitespaces)
      return String(repeating: "#", count: size) + " " + text
    case .rule: return "---"
    case .raw: return line.words
    case .card(let ref): return link(line.words, ref)
    case .code(let language):
      let text = line.words
      let longest = text.matches(of: /`{3,}/).map(\.output.count).max() ?? 2
      let fence = String(repeating: "`", count: longest + 1)
      return fence + (language ?? "") + "\n" + text + "\n" + fence
    case .table(let table): return self.table(table)
    }
  }

  private static func table(_ table: Table) -> String {
    let rows = table.rows.map { row in
      table.sides.indices.map { column -> String in
        let words = column < row.count ? inline(row[column], isCell: true) : ""
        var safe = ""
        for sign in words.trimmingCharacters(in: .whitespacesAndNewlines) {
          if sign == "|" {
            // A backslash before the sign would be taken for its own.
            safe += safe.last == "\\" ? "\\&#124;" : "\\|"
          } else {
            safe.append(sign)
          }
        }
        return safe
      }
    }
    let line = table.sides.map { side in
      switch side {
      case .center: ":---:"
      case .right: "---:"
      case .left: ":---"
      case nil: "---"
      }
    }
    return ([rows.first ?? [], line] + rows.dropFirst())
      .map { "| " + $0.joined(separator: " | ") + " |" }.joined(separator: "\n")
  }

  // MARK: Words

  static func link(_ title: String, _ ref: Ref) -> String {
    let name = title.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    return "[\(name.isEmpty ? "…" : escaped(Array(name)))](\(ref.address))"
  }

  private static func paragraph(_ runs: [Run]) -> String {
    let text = inline(runs)
    return text.split(separator: "\n", omittingEmptySubsequences: false).map(first)
      .joined(separator: "\n")
  }

  /// What would mean something else at the beginning of a line gets a backslash.
  private static func first(_ line: Substring) -> String {
    let gap = line.prefix(while: \.isWhitespace)
    let rest = line.dropFirst(gap.count)
    guard let sign = rest.first else { return String(line) }
    let after = rest.dropFirst()
    let ends = after.first?.isWhitespace != false
    func only(_ signs: String) -> Bool { rest.allSatisfy { signs.contains($0) || $0.isWhitespace } }
    let isMeant =
      switch sign {
      case "-": ends || only("-") || (only("-|:") && rest.contains { "|:".contains($0) })
      case "+": ends
      case "=": only("=")
      case ">": true
      case "#":
        rest.drop { $0 == "#" }.first?.isWhitespace != false && rest.prefix { $0 == "#" }.count <= 6
      case "|", ":": only("-|:") && rest.contains("-")
      default: false
      }
    if isMeant { return gap + "\\" + rest }
    let digits = rest.prefix { $0.isASCII && $0.isNumber }
    let point = rest.dropFirst(digits.count)
    if !digits.isEmpty, let sign = point.first, ".)".contains(sign),
      point.dropFirst().first?.isWhitespace != false
    {
      return gap + digits + "\\" + point
    }
    return String(line)
  }

  private struct Cell {
    var sign: Character
    var style: Style
    var link: String?
    var record: Ref?
    /// A record is one cell, and its name goes along.
    var name = ""
  }
  private enum Mark: Equatable {
    case link(String)
    case style(Style)
  }

  static func inline(_ runs: [Run], isCell: Bool = false) -> String {
    var cells: [Cell] = runs.flatMap { run -> [Cell] in
      if let record = run.record {
        return [Cell(sign: "\u{FFFC}", style: run.style, record: record, name: run.text)]
      }
      return run.text.map { Cell(sign: $0, style: run.style, link: run.link) }
    }
    // Nothing is seen of a new line at the end, or of spaces at the beginning.
    while let last = cells.last, last.record == nil, last.sign.isWhitespace { cells.removeLast() }
    let start = cells.firstIndex { $0.record != nil || !$0.sign.isWhitespace } ?? 0
    cells.removeFirst(start)
    // Markdown reads no `** strong **`, so spaces at the ends stand outside.
    for style in [Style.bold, .italic, .strike] {
      var at = 0
      while at < cells.count {
        guard cells[at].style.contains(style) else {
          at += 1
          continue
        }
        let from = at
        while at < cells.count, cells[at].style.contains(style) { at += 1 }
        let isGap = { (index: Int) in cells[index].record == nil && cells[index].sign.isWhitespace }
        var (low, high) = (from, at - 1)
        while low <= high, isGap(low) {
          cells[low].style.remove(style)
          low += 1
        }
        while high > low, isGap(high) {
          cells[high].style.remove(style)
          high -= 1
        }
      }
    }

    var result = ""
    var open: [Mark] = []
    var at = 0
    func marks(_ cell: Cell) -> [Mark] {
      (cell.link.map { [.link($0)] } ?? [])
        + [Style.bold, .italic, .strike].filter { cell.style.contains($0) }.map(Mark.style)
    }
    func length(_ mark: Mark) -> Int { cells[at...].prefix { marks($0).contains(mark) }.count }
    func isWord(_ index: Int) -> Bool {
      guard cells.indices.contains(index) else { return false }
      return cells[index].record == nil && !cells[index].sign.isGap && !cells[index].sign.isMark
    }
    func isMark(_ index: Int) -> Bool {
      cells.indices.contains(index) && (cells[index].record != nil || cells[index].sign.isMark)
    }
    func sign(_ mark: Mark) -> String {
      switch mark {
      case .link: "["
      case .style(.bold): "**"
      case .style(.italic): "*"
      default: "~~"
      }
    }
    func close(_ mark: Mark) {
      if case .link(let address) = mark {
        result += "](" + safe(address) + ")"
      } else {
        result += sign(mark)
      }
    }
    while at < cells.count {
      let cell = cells[at]
      let wanted = marks(cell)
      if let index = open.firstIndex(where: { !wanted.contains($0) }) {
        let closing = open[index...].reversed()
        closing.forEach(close)
        // Markdown sees no end between a mark and a letter, as Chinese puts them.
        if closing.contains(where: { if case .style = $0 { true } else { false } }),
          isMark(at - 1), isWord(at)
        {
          result += " "
        }
        open.removeSubrange(index...)
      }
      let new = wanted.filter { !open.contains($0) }
      // An address that stands for itself is found again without signs around it.
      if open.isEmpty, wanted.count == 1, case .link(let address) = wanted[0] {
        let count = length(wanted[0])
        let text = String(cells[at..<(at + count)].map(\.sign))
        let after = at + count < cells.count ? cells[at + count] : nil
        let ends = after.map { $0.record == nil && $0.sign.isWhitespace } ?? true
        if text == address, address.wholeMatch(of: /https?:\/\/\S+[\w\/]/) != nil, ends,
          cells[at..<(at + count)].allSatisfy({ !$0.style.contains(.code) })
        {
          result += text
          at += count
          continue
        }
      }
      if !new.isEmpty {
        if new.contains(where: { if case .style = $0 { true } else { false } }), open.isEmpty,
          isMark(at), isWord(at - 1)
        {
          result += " "
        }
        // What lasts longest is opened first.
        for mark in new.enumerated().sorted(by: {
          let (a, b) = (length($0.element), length($1.element))
          return a == b ? $0.offset < $1.offset : a > b
        }).map(\.element) {
          result += sign(mark)
          open.append(mark)
        }
      }
      if let record = cell.record {
        result += link(cell.name, record)
        at += 1
        continue
      }
      let same = cells[at...].prefix {
        $0.record == nil && $0.style == cell.style && $0.link == cell.link
      }
      let text = same.map(\.sign)
      if cell.style.contains(.code) {
        result += code(String(text))
      } else {
        result += escaped(text, before: at > 0 ? cells[at - 1].sign : nil, isCell: isCell)
      }
      at += text.count
    }
    open.reversed().forEach(close)
    return result
  }

  private static func code(_ text: String) -> String {
    let inside = text.replacing("\n", with: " ")
    let longest = inside.matches(of: /`+/).map(\.output.count).max() ?? 0
    let fence = String(repeating: "`", count: longest + 1)
    let pad = inside.hasPrefix("`") || inside.hasSuffix("`") ? " " : ""
    return fence + pad + inside + pad + fence
  }

  private static func safe(_ address: String) -> String {
    let signs: [Character: String] = ["(": "%28", ")": "%29", "\"": "%22", " ": "%20", "\n": "%0A"]
    return address.map { signs[$0] ?? String($0) }.joined()
  }

  private static func escaped(_ text: [Character], before: Character? = nil, isCell: Bool = false)
    -> String
  {
    var result = ""
    func isLetter(_ index: Int) -> Bool {
      text.indices.contains(index)
        && (text[index] == "_" || text[index].isASCII && (text[index].isLetter || text[index].isNumber))
    }
    for (at, sign) in text.enumerated() {
      switch sign {
      case "`", "*", "\\", "~", "[", "]": result += "\\" + String(sign)
      case "_": result += isLetter(at - 1) && isLetter(at + 1) ? "_" : "\\_"
      case "&":
        let rest = String(text[(at + 1)...].prefix(40))
        result += rest.prefixMatch(of: /#?\w+;/) != nil ? "\\&" : "&"
      case "<":
        let rest = String(text[(at + 1)...].prefix(80))
        let isAddress = rest.prefixMatch(of: /(?i)[a-z][\w+.\-]*[:@]/) != nil
        let isBreak = isCell && rest.prefixMatch(of: /(?i)br\s*\/?>/) != nil
        result += isAddress || isBreak ? "\\<" : "<"
      case "\n":
        if isCell {
          result += "<br>"
          continue
        }
        // Two of them in a row would be an empty line, which ends the paragraph.
        let previous = at > 0 ? text[at - 1] : before
        let next = at + 1 < text.count ? text[at + 1] : "x"
        result += previous == "\n" || previous == nil || next.isWhitespace ? "\\\n" : "\n"
      default: result.append(sign)
      }
    }
    return result
  }
}

/// A page of lines and the text it was read from.
public struct Page: Sendable {
  public private(set) var lines: [Line]
  private let content: String
  /// How each block was written before. One that says the same is written the same way again.
  private var sources: [String: String] = [:]

  public init(_ content: String) {
    self.content = content
    let parts = Reader.read(content)
    lines = parts.flatMap(\.lines)
    for part in parts { sources[Writer.write(part.lines)] = part.source }
  }

  /// The Markdown of these lines. What nobody touched keeps every sign it had.
  public func write(_ now: [Line]) -> String {
    if now == lines { return content }
    let blocks = Writer.blocks(now, depth: 0)
    return Writer.join(
      blocks.map { Writer.Block(kind: $0.kind, text: sources[$0.text] ?? $0.text) })
  }
}
