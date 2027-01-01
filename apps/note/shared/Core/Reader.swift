import Foundation

/// Reads the Markdown of a note. What the app can't show stays a line of its own with its source.
struct Reader {
  private var boxes = 0
  private var hasDefinitions = false

  struct Part {
    let source: String
    let lines: [Line]
  }

  static func read(_ content: String) -> [Part] {
    let text = content.replacing("\r\n", with: "\n").replacing("\r", with: "\n")
    let lines = text.split(separator: "\n", omittingEmptySubsequences: false).map(untabbed)
    var reader = Reader()
    reader.hasDefinitions = lines.contains {
      $0.prefixMatch(of: /\ {0,3}\[[^\]]+\]:\s*\S/) != nil
    }
    var parts: [Part] = []
    var at = 0
    while at < lines.count {
      if lines[at].isBlank {
        at += 1
        continue
      }
      let start = at
      let before = reader.boxes
      do {
        let found = try reader.block(lines, &at, level: 0, boxes: [])
        parts.append(Part(source: lines[start..<at].joined(separator: "\n"), lines: found))
      } catch {
        reader.boxes = before
        at = max(at, start + 1)
        // The block ends where the next one can begin for certain.
        while at < lines.count, !lines[at].isBlank || Self.goesOn(lines, at) { at += 1 }
        var end = at
        while lines[end - 1].isBlank { end -= 1 }
        let source = lines[start..<end].joined(separator: "\n")
        parts.append(Part(source: source, lines: [Line(.raw, [Run(source)])]))
      }
    }
    return parts
  }
  private static func goesOn(_ lines: [String], _ at: Int) -> Bool {
    lines[at...].first { !$0.isBlank }.map { $0.indent >= 2 } ?? false
  }

  private static func untabbed(_ line: Substring) -> String {
    guard line.prefix(while: \.isWhitespace).contains("\t") else { return String(line) }
    var result = ""
    var rest = line
    while let next = rest.first, next == " " || next == "\t" {
      result += next == " " ? " " : String(repeating: " ", count: 4 - result.count % 4)
      rest.removeFirst()
    }
    return result + rest
  }

  private mutating func blocks(_ lines: [String], level: Int, boxes: [Box]) throws -> [Line] {
    var result: [Line] = []
    var at = 0
    while at < lines.count {
      if lines[at].isBlank { at += 1 } else {
        result += try block(lines, &at, level: level, boxes: boxes)
      }
    }
    return result
  }

  /// Reads one block and moves `at` behind it.
  private mutating func block(_ lines: [String], _ at: inout Int, level: Int, boxes: [Box]) throws
    -> [Line]
  {
    let line = lines[at]
    func made(_ kind: Line.Kind, _ runs: [Run] = []) -> Line {
      Line(kind, level: level, boxes: boxes, runs)
    }
    if let table = try table(lines, &at) { return [made(.table(table))] }
    if line.indent >= 4 {
      var code: [String] = []
      while at < lines.count, lines[at].isBlank || lines[at].indent >= 4 {
        code.append(String(lines[at].dropFirst(4)))
        at += 1
      }
      while code.last?.isBlank == true {
        code.removeLast()
        at -= 1
      }
      return [made(.code(nil), [Run(code.joined(separator: "\n"))].filter { !$0.text.isEmpty })]
    }
    if let fence = Fence(line) {
      at += 1
      var code: [String] = []
      while at < lines.count, !fence.isClosed(by: lines[at]) {
        code.append(String(lines[at].dropFirst(min(fence.indent, lines[at].indent))))
        at += 1
      }
      // Without an end, the last line break is that of the note.
      if at == lines.count, code.last == "" { code.removeLast() }
      at = min(lines.count, at + 1)
      let text = code.joined(separator: "\n")
      let language = fence.info.isEmpty ? nil : fence.info
      return [made(.code(language), text.isEmpty ? [] : [Run(text)])]
    }
    if line.quoted != nil { return try quote(lines, &at, level: level, boxes: boxes) }
    if line.isRule {
      at += 1
      return [made(.rule)]
    }
    if let mark = Mark(line) { return try list(lines, &at, mark, level: level, boxes: boxes) }
    if let (size, words) = line.heading {
      at += 1
      return [made(.heading(min(3, size)), try inline(words))]
    }
    var paragraph = [line]
    at += 1
    while at < lines.count, !lines[at].isBlank {
      let next = lines[at]
      if let size = next.underline {
        at += 1
        // Markdown can't write a heading of two lines with a `#`.
        if paragraph.count > 1 { throw Unsure() }
        return [made(.heading(size), try inline(paragraph[0]))]
      }
      if next.indent < 4, Self.interrupts(lines, at) { break }
      paragraph.append(next)
      at += 1
    }
    let runs = try inline(paragraph.joined(separator: "\n"))
    if level == 0, let one = runs.alone, let ref = one.record {
      return [made(.card(ref), [Run(one.text)])]
    }
    return [made(.text, runs)]
  }

  private func inline(_ text: String) throws -> [Run] {
    try InlineReader.read(
      text.replacing(Self.lazy, with: "").trimmingCharacters(in: .whitespacesAndNewlines),
      hasDefinitions: hasDefinitions)
  }

  /// Whether this line begins something else in the middle of a paragraph.
  private static func interrupts(_ lines: [String], _ at: Int) -> Bool {
    let line = lines[at]
    if isOther(line) { return true }
    if let mark = Mark(line), !mark.isEmpty, mark.number == nil || mark.number == 1 { return true }
    return at + 1 < lines.count && head(line, lines[at + 1]) != nil
  }
  private static func isOther(_ line: String) -> Bool {
    Fence(line) != nil || line.quoted != nil || line.isRule || line.heading != nil
  }

  /// The line in the paragraph that began above, in a quote or a list. It lacks their sign, and may look like
  /// something else, so it gets a sign that no other line begins with.
  private static let lazy = "\0"

  // MARK: Quotes, callouts and folds

  private mutating func quote(_ lines: [String], _ at: inout Int, level: Int, boxes: [Box]) throws
    -> [Line]
  {
    // Neither the app nor its rivals have a use for a quote inside a list.
    if level > 0 { throw Unsure() }
    var inside: [String] = []
    while at < lines.count {
      if let words = lines[at].quoted {
        inside.append(words)
      } else if lines[at].isBlank || Self.isOther(lines[at]) || Mark(lines[at]) != nil
        || !ends(inside)
      {
        break
      } else {
        inside.append(Self.lazy + lines[at])
      }
      at += 1
    }
    self.boxes += 1
    let id = self.boxes
    if let sign = inside.first?.firstMatch(of: /^\s{0,3}\[!([A-Za-z][\w-]*)\]([-+]?)(?:\s+(.*\S))?\s*$/) {
      let word = sign.1.uppercased()
      if !sign.2.isEmpty {
        let own = boxes + [Box(id: id, .fold(word))]
        let title = Line(.title, boxes: own, try inline(String(sign.3 ?? "")))
        return [title] + (try self.blocks(Array(inside.dropFirst()), level: 0, boxes: own))
      }
      let own = boxes + [Box(id: id, .callout(word))]
      // Obsidian allows a title there. It becomes the first words.
      let title = sign.3.map { [String($0)] } ?? []
      let found = try self.blocks(title + inside.dropFirst(), level: 0, boxes: own)
      return found.isEmpty ? [Line(boxes: own)] : found
    }
    let own = boxes + [Box(id: id, .quote)]
    let found = try self.blocks(inside, level: 0, boxes: own)
    return found.isEmpty ? [Line(boxes: own)] : found
  }

  /// Whether a line without a sign still belongs to the paragraph at the end of these.
  private func ends(_ lines: [String]) -> Bool {
    guard let last = lines.last, !last.isBlank else { return false }
    var copy = self
    guard let line = try? copy.blocks(lines, level: 0, boxes: []).last else { return false }
    switch line.kind {
    case .text, .point, .number, .task, .card: return true
    default: return false
    }
  }

  // MARK: Lists

  private mutating func list(
    _ lines: [String], _ at: inout Int, _ first: Mark, level: Int, boxes: [Box]
  ) throws -> [Line] {
    var result: [Line] = []
    var number = first.number ?? 0
    while at < lines.count, lines[at].indent < 4, !lines[at].isRule, let mark = Mark(lines[at]),
      mark.sign == first.sign
    {
      var inside = [String(lines[at].dropFirst(mark.offset))]
      at += 1
      // A point without words ends at an empty line.
      let isEmpty = mark.isEmpty && at < lines.count && lines[at].isBlank
      while at < lines.count, !isEmpty {
        let line = lines[at]
        if line.isBlank {
          inside.append("")
        } else if line.indent >= mark.offset {
          inside.append(String(line.dropFirst(mark.offset)))
        } else if Self.isOther(line) || Mark(line) != nil || !ends(inside) {
          break
        } else {
          inside.append(Self.lazy + line)
        }
        at += 1
      }
      while inside.count > 1, inside.last!.isBlank {
        inside.removeLast()
        at -= 1
      }
      var kind: Line.Kind = first.number == nil ? .point : .number(number)
      if first.number == nil, let box = inside[0].prefixMatch(of: /\[([ xX])\](?:\s+|$)/) {
        kind = .task(box.1 != " ")
        inside[0] = String(inside[0][box.range.upperBound...])
      }
      number += 1
      // Without words of its own, what hangs on it would become its words.
      var words: [Run] = []
      var below = inside[...]
      if !inside[0].isBlank {
        var end = 0
        guard let own = try block(inside, &end, level: 1, boxes: []).first, own.kind == .text else {
          throw Unsure()
        }
        words = own.runs
        below = inside[end...]
      } else if inside.contains(where: { !$0.isBlank }) {
        throw Unsure()
      }
      result.append(Line(kind, level: level, boxes: boxes, words))
      result += try blocks(Array(below), level: level + 1, boxes: boxes)
      let next = lines[at...].firstIndex { !$0.isBlank }
      if let next, let mark = Mark(lines[next]), mark.sign == first.sign, !lines[next].isRule {
        at = next
      }
    }
    return result
  }

  // MARK: Tables

  /// The sides of the columns if these two lines begin a table.
  private static func head(_ line: String, _ below: String) -> [Table.Side?]? {
    guard line.indent < 4, below.indent < 4, line.contains("|"), below.contains("-"),
      below.allSatisfy({ "|-: ".contains($0) })
    else { return nil }
    var parts = below.trimmingCharacters(in: .whitespaces).components(separatedBy: "|")
      .map { $0.trimmingCharacters(in: .whitespaces) }
    if parts.first == "" { parts.removeFirst() }
    if parts.last == "" { parts.removeLast() }
    guard !parts.isEmpty, parts.allSatisfy({ $0.wholeMatch(of: /:?-+:?/) != nil }),
      cells(line).count == parts.count
    else { return nil }
    // One column without any `|` below it would be a heading.
    if parts.count == 1, !below.contains("|") && !below.contains(":") { return nil }
    return parts.map {
      switch ($0.hasPrefix(":"), $0.hasSuffix(":")) {
      case (true, true): .center
      case (true, false): .left
      case (false, true): .right
      case (false, false): nil
      }
    }
  }
  private static func cells(_ line: String) -> [String] {
    var result = [""]
    var isEscaped = false
    for sign in line.trimmingCharacters(in: .whitespaces) {
      if sign == "|" {
        if isEscaped {
          result[result.count - 1].removeLast()
          result[result.count - 1].append(sign)
        } else {
          result.append("")
        }
      } else {
        result[result.count - 1].append(sign)
      }
      isEscaped = sign == "\\" && !isEscaped
    }
    if result.first?.isBlank == true { result.removeFirst() }
    if result.last?.isBlank == true { result.removeLast() }
    return result.map { $0.trimmingCharacters(in: .whitespaces) }
  }
  private func table(_ lines: [String], _ at: inout Int) throws -> Table? {
    guard at + 1 < lines.count, let sides = Self.head(lines[at], lines[at + 1]) else { return nil }
    var rows = [Self.cells(lines[at])]
    at += 2
    while at < lines.count, !lines[at].isBlank, lines[at].indent < 4,
      lines[at].contains("|") || !Self.interrupts(lines, at)
    {
      rows.append(Self.cells(lines[at]))
      at += 1
    }
    return Table(
      rows: try rows.map { row in
        try sides.indices.map { column in
          guard column < row.count else { return [] }
          return joined(
            try inline(row[column]).map { run in
              var run = run
              if run.record == nil, !run.style.contains(.code) {
                run.text = run.text.replacing(/(?i)<br\s*\/?>/, with: "\n")
              }
              return run
            })
        }
      }, sides: sides)
  }
}

extension [Run] {
  /// The only thing in a line, apart from spaces.
  fileprivate var alone: Run? {
    let some = filter { $0.record != nil || !$0.text.isBlank }
    return some.count == 1 ? some[0] : nil
  }
}

private struct Fence {
  let sign: Character
  let count: Int
  let indent: Int
  let info: String
  init?(_ line: String) {
    indent = line.indent
    let rest = line.dropFirst(indent)
    guard indent < 4, let sign = rest.first, sign == "`" || sign == "~" else { return nil }
    self.sign = sign
    count = rest.prefix { $0 == sign }.count
    info = rest.dropFirst(count).trimmingCharacters(in: .whitespaces)
    if count < 3 || (sign == "`" && info.contains("`")) { return nil }
  }
  func isClosed(by line: String) -> Bool {
    let rest = line.trimmingCharacters(in: .whitespaces)
    return line.indent < 4 && rest.count >= count && rest.allSatisfy { $0 == sign }
  }
}

/// The sign at the beginning of a point or a number.
private struct Mark {
  let sign: Character
  let number: Int?
  /// Where its words begin.
  let offset: Int
  let isEmpty: Bool
  init?(_ line: String) {
    let indent = line.indent
    guard indent < 4 else { return nil }
    let rest = line.dropFirst(indent)
    let digits = rest.prefix { $0.isASCII && $0.isNumber }
    let after = rest.dropFirst(digits.count)
    guard let sign = after.first, digits.count <= 9,
      digits.isEmpty ? "-+*".contains(sign) : ".)".contains(sign)
    else { return nil }
    let words = after.dropFirst()
    let gap = words.prefix { $0 == " " }.count
    isEmpty = words.allSatisfy(\.isWhitespace)
    guard isEmpty || gap > 0 else { return nil }
    (self.sign, number) = (sign, Int(digits))
    // Further away it is code that begins one space after the sign.
    offset = indent + digits.count + 1 + (isEmpty || gap > 4 ? 1 : gap)
  }
}

extension StringProtocol {
  fileprivate var isBlank: Bool { allSatisfy(\.isWhitespace) }
  fileprivate var indent: Int { prefix { $0 == " " }.count }
  /// The rest of a line that begins with `>`.
  fileprivate var quoted: String? {
    let rest = dropFirst(indent)
    guard indent < 4, rest.first == ">" else { return nil }
    let words = rest.dropFirst()
    return String(words.first == " " ? words.dropFirst() : words)
  }
  fileprivate var isRule: Bool {
    let signs = filter { !$0.isWhitespace }
    guard indent < 4, signs.count >= 3, let sign = signs.first, "-*_".contains(sign) else {
      return false
    }
    return signs.allSatisfy { $0 == sign }
  }
  /// The line below a heading.
  fileprivate var underline: Int? {
    let rest = trimmingCharacters(in: .whitespaces)
    guard indent < 4, let sign = rest.first, rest.allSatisfy({ $0 == sign }) else { return nil }
    return sign == "=" ? 1 : sign == "-" ? 2 : nil
  }
  fileprivate var heading: (Int, String)? {
    let rest = dropFirst(indent)
    let size = rest.prefix { $0 == "#" }.count
    let words = rest.dropFirst(size)
    guard indent < 4, (1...6).contains(size), words.first?.isWhitespace != false else { return nil }
    var text = words.trimmingCharacters(in: .whitespaces)
    let signs = text.reversed().prefix { $0 == "#" }.count
    if signs == text.count {
      text = ""
    } else if signs > 0, text.dropLast(signs).last?.isWhitespace == true {
      text = text.dropLast(signs).trimmingCharacters(in: .whitespaces)
    }
    return (size, text)
  }
}
