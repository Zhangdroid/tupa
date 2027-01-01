import Foundation

/// Markdown that this app would not write back as it was. The block stays as its source then.
struct Unsure: Error {}

/// Reads the words of one paragraph, as CommonMark describes it.
struct InlineReader {
  private enum Node {
    case text(String)
    case record(Ref, String)
    /// A row of `*`, `_` or `~` that may begin or end something.
    case sign(Character, Int, opens: Bool, closes: Bool)
    case bracket
  }
  private struct Piece {
    var node: Node
    var style: Style = []
    var link: String?
  }

  private let text: [Character]
  private var at = 0
  private var pieces: [Piece] = []
  private var words = ""
  /// Brackets that may still become a link, by their place in `pieces`.
  private var brackets: [Int] = []
  private let hasDefinitions: Bool

  /// `hasDefinitions` is set when the note keeps addresses apart from the words.
  static func read(_ text: String, hasDefinitions: Bool = false) throws -> [Run] {
    var reader = InlineReader(text: Array(text), hasDefinitions: hasDefinitions)
    try reader.walk()
    return reader.runs()
  }
  private init(text: [Character], hasDefinitions: Bool) {
    (self.text, self.hasDefinitions) = (text, hasDefinitions)
  }

  private mutating func flush() {
    if !words.isEmpty { pieces.append(Piece(node: .text(words))) }
    words = ""
  }

  private mutating func walk() throws {
    while at < text.count {
      let sign = text[at]
      switch sign {
      case "\\":
        if at + 1 < text.count, text[at + 1] == "\n" {
          at += 1
          newLine()
        } else if at + 1 < text.count, text[at + 1].isMarkdownSign {
          words.append(text[at + 1])
          at += 2
        } else {
          words.append(sign)
          at += 1
        }
      case "\n": newLine()
      case "`": code()
      case "*", "_", "~": delimiter(sign)
      case "[":
        flush()
        brackets.append(pieces.count)
        pieces.append(Piece(node: .bracket))
        at += 1
      case "]": try close()
      case "<": angle()
      case "&": try entity()
      default:
        words.append(sign)
        at += 1
      }
    }
    flush()
    pair(from: 0)
  }

  private mutating func newLine() {
    while words.last == " " { words.removeLast() }
    words.append("\n")
    at += 1
    while at < text.count, text[at] == " " { at += 1 }
  }

  private mutating func code() {
    var end = at
    while end < text.count, text[end] == "`" { end += 1 }
    let length = end - at
    var next = end
    while next < text.count {
      guard text[next] == "`" else {
        next += 1
        continue
      }
      var last = next
      while last < text.count, text[last] == "`" { last += 1 }
      if last - next == length {
        var inside = String(text[end..<next]).replacing("\n", with: " ")
        if inside.hasPrefix(" "), inside.hasSuffix(" "), inside.contains(where: { $0 != " " }) {
          inside = String(inside.dropFirst().dropLast())
        }
        flush()
        pieces.append(Piece(node: .text(inside), style: .code))
        at = last
        return
      }
      next = last
    }
    words += String(repeating: "`", count: length)
    at = end
  }

  private mutating func delimiter(_ sign: Character) {
    var end = at
    while end < text.count, text[end] == sign { end += 1 }
    let count = end - at
    let before = at > 0 ? text[at - 1] : " "
    let after = end < text.count ? text[end] : " "
    let left = !after.isGap && (!after.isMark || before.isGap || before.isMark)
    let right = !before.isGap && (!before.isMark || after.isGap || after.isMark)
    let opens = sign == "_" ? left && (!right || before.isMark) : left
    let closes = sign == "_" ? right && (!left || after.isMark) : right
    flush()
    if sign == "~" {
      if count < 2 {
        words.append(sign)
      } else {
        // An odd one stands outside of what is struck out.
        let isAfter = closes && !opens
        if count % 2 == 1, !isAfter { pieces.append(Piece(node: .text("~"))) }
        for _ in 0..<count / 2 {
          pieces.append(Piece(node: .sign(sign, 2, opens: opens, closes: closes)))
        }
        if count % 2 == 1, isAfter { pieces.append(Piece(node: .text("~"))) }
      }
    } else {
      pieces.append(Piece(node: .sign(sign, count, opens: opens, closes: closes)))
    }
    at = end
  }

  private mutating func close() throws {
    guard let start = brackets.popLast() else {
      words.append("]")
      at += 1
      return
    }
    guard let (address, end) = destination(from: at + 1) else {
      if hasDefinitions { throw Unsure() }
      words.append("]")
      at += 1
      return
    }
    // Such an address is no link anywhere.
    guard address.prefixMatch(of: /(?i)(javascript|vbscript|file|data):/) == nil else {
      throw Unsure()
    }
    flush()
    pair(from: start + 1)
    if let ref = Ref(address: address) {
      let name = pieces[(start + 1)...].map { piece in
        switch piece.node {
        case .text(let text), .record(_, let text): text
        case .sign(let sign, let count, _, _): String(repeating: sign, count: count)
        case .bracket: "["
        }
      }.joined()
      pieces.removeSubrange(start...)
      pieces.append(Piece(node: .record(ref, name)))
    } else {
      for index in (start + 1)..<pieces.count { pieces[index].link = address }
      pieces.remove(at: start)
      // A link holds no other link, so what is open before it stays words.
      brackets = []
    }
    at = end
  }

  /// `(address "title")`. The title has no place in a note, so a link with one is left alone.
  private func destination(from start: Int) -> (String, Int)? {
    var next = start
    func skip() { while next < text.count, text[next].isGap { next += 1 } }
    guard next < text.count, text[next] == "(" else { return nil }
    next += 1
    skip()
    var address = ""
    if next < text.count, text[next] == "<" {
      next += 1
      while next < text.count, text[next] != ">" {
        if text[next] == "\n" || text[next] == "<" { return nil }
        if text[next] == "\\", next + 1 < text.count, text[next + 1].isMarkdownSign { next += 1 }
        address.append(text[next])
        next += 1
      }
      next += 1
    } else {
      var depth = 0
      while next < text.count, !text[next].isGap {
        if text[next] == "\\", next + 1 < text.count, text[next + 1].isMarkdownSign {
          next += 1
        } else if text[next] == "(" {
          depth += 1
        } else if text[next] == ")" {
          if depth == 0 { break }
          depth -= 1
        }
        address.append(text[next])
        next += 1
      }
      if depth != 0 { return nil }
    }
    skip()
    if next < text.count, let end = ["\"": "\"", "'": "'", "(": ")"][text[next]] as Character? {
      next += 1
      while next < text.count, text[next] != end { next += text[next] == "\\" ? 2 : 1 }
      next += 1
      skip()
    }
    guard next < text.count, text[next] == ")" else { return nil }
    return (address, next + 1)
  }

  /// `<https://example.com>` and `<mia@example.com>`.
  private mutating func angle() {
    let rest = String(text[at...].prefix(2000))
    if let found = rest.prefixMatch(of: /<([A-Za-z][A-Za-z0-9+.\-]{1,31}:[^<>\s]*)>/) {
      flush()
      let address = String(found.1)
      pieces.append(Piece(node: .text(address), link: address))
      at += found.0.count
    } else if let found = rest.prefixMatch(
      of: /<([A-Za-z0-9.!#$%&'*+\/=?^_`{|}~\-]+@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)*)>/)
    {
      flush()
      pieces.append(Piece(node: .text(String(found.1)), link: "mailto:" + found.1))
      at += found.0.count
    } else {
      words.append("<")
      at += 1
    }
  }

  private static let names: [String: String] = [
    "amp": "&", "lt": "<", "gt": ">", "quot": "\"", "apos": "'", "nbsp": "\u{a0}", "copy": "©",
    "reg": "®", "trade": "™", "hellip": "…", "ndash": "–", "mdash": "—", "euro": "€", "deg": "°",
    "laquo": "«", "raquo": "»", "ldquo": "“", "rdquo": "”", "lsquo": "‘", "rsquo": "’",
    "times": "×", "middot": "·", "bull": "•",
  ]
  private mutating func entity() throws {
    let rest = String(text[at...].prefix(40))
    if let found = rest.prefixMatch(of: /&#(?:[xX]([0-9a-fA-F]{1,6})|([0-9]{1,7}));/) {
      let value = found.1.flatMap { UInt32($0, radix: 16) } ?? found.2.flatMap { UInt32($0) } ?? 0
      let sign = value == 0 ? nil : Unicode.Scalar(value)
      words.unicodeScalars.append(sign ?? "\u{FFFD}")
      at += found.0.count
    } else if let found = rest.prefixMatch(of: /&([A-Za-z][A-Za-z0-9]{1,31});/) {
      guard let sign = Self.names[String(found.1)] else { throw Unsure() }
      words += sign
      at += found.0.count
    } else {
      words.append("&")
      at += 1
    }
  }

  /// Finds what belongs together among the signs after `start`, the way CommonMark counts them.
  private mutating func pair(from start: Int) {
    var next = start
    while next < pieces.count {
      guard case .sign(let sign, let count, let closerOpens, true) = pieces[next].node, count > 0
      else {
        next += 1
        continue
      }
      var before = next - 1
      var found = false
      while before >= start {
        if case .sign(sign, let other, true, let openerCloses) = pieces[before].node, other > 0 {
          let odd =
            sign != "~" && (openerCloses || closerOpens) && (other + count) % 3 == 0
            && !(other % 3 == 0 && count % 3 == 0)
          // `~~~~` strikes out nothing.
          if !odd, sign != "~" || before < next - 1 {
            found = true
            break
          }
        }
        before -= 1
      }
      guard found, case .sign(_, let other, _, let openerCloses) = pieces[before].node else {
        next += 1
        continue
      }
      let used = other >= 2 && count >= 2 ? 2 : 1
      let style: Style = sign == "~" ? .strike : used == 2 ? .bold : .italic
      for index in (before + 1)..<next {
        pieces[index].style.insert(style)
        // Whatever stayed open between the two is only words now.
        if case .sign(let sign, let count, _, _) = pieces[index].node {
          pieces[index].node = .text(String(repeating: sign, count: count))
        }
      }
      pieces[before].node = .sign(sign, other - used, opens: true, closes: openerCloses)
      pieces[next].node = .sign(sign, count - used, opens: closerOpens, closes: true)
    }
    for index in start..<max(start, pieces.count) {
      if case .sign(let sign, let count, _, _) = pieces[index].node {
        pieces[index].node = .text(String(repeating: sign, count: count))
      }
    }
  }

  private func runs() -> [Run] {
    var result: [Run] = []
    for piece in pieces {
      let next: Run
      switch piece.node {
      case .text(let text): next = Run(text, piece.style, link: piece.link)
      case .record(let ref, let name): next = Run(name, piece.style, record: ref)
      case .bracket: next = Run("[", piece.style, link: piece.link)
      case .sign(let sign, let count, _, _):
        next = Run(String(repeating: sign, count: count), piece.style, link: piece.link)
      }
      result.append(next)
    }
    return joined(joined(result).flatMap(linked))
  }
}

/// Neighbors of one look become one.
func joined(_ runs: [Run]) -> [Run] {
  var result: [Run] = []
  for run in runs where !run.text.isEmpty || run.record != nil {
    if let last = result.last, last.record == nil, run.record == nil, last.style == run.style,
      last.link == run.link
    {
      result[result.count - 1].text += run.text
    } else {
      result.append(run)
    }
  }
  return result
}

/// Addresses in plain words can be touched too.
func linked(_ run: Run) -> [Run] {
  guard run.link == nil, run.record == nil, !run.style.contains(.code), run.text.contains("://")
  else { return [run] }
  var result: [Run] = []
  var rest = run.text[...]
  /// Where words begin that are no address yet.
  var plain = rest.startIndex
  while let found = rest.firstMatch(of: /(?i)https?:\/\/[^\s<>|"“”‘’，。、；：！？（）《》【】「」…]+/) {
    var end = found.range.upperBound
    while end > found.range.lowerBound {
      let last = rest[rest.index(before: end)]
      let text = rest[found.range.lowerBound..<end]
      let isOpen = last == ")" && text.count(where: { $0 == "(" }) < text.count(where: { $0 == ")" })
      guard ".,;:!?'*_~[]".contains(last) || isOpen else { break }
      end = rest.index(before: end)
    }
    if found.range.lowerBound > run.text.startIndex,
      run.text[run.text.index(before: found.range.lowerBound)].isSchemeSign
    {
      // Such as `xhttps://`.
      rest = rest[max(end, rest.index(after: found.range.lowerBound))...]
      continue
    }
    let address = String(rest[found.range.lowerBound..<end])
    guard address.count > 8 else { break }
    result.append(Run(String(run.text[plain..<found.range.lowerBound]), run.style))
    result.append(Run(address, run.style, link: address))
    rest = rest[end...]
    plain = end
  }
  result.append(Run(String(run.text[plain...]), run.style))
  return result
}

extension Character {
  /// A sign that a backslash takes the meaning from.
  var isMarkdownSign: Bool { "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~".contains(self) }
  var isSchemeSign: Bool { isASCII && (isLetter || isNumber || ".+-".contains(self)) }
  var isGap: Bool { isWhitespace }
  var isMark: Bool { isMarkdownSign || isPunctuation || isSymbol && unicodeScalars.count == 1 }
}
