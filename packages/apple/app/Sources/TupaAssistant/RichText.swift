import Foundation

/// The little formatting that models use: paragraphs, lists, bold and links.
public struct TextBlock: Hashable, Sendable {
  /// The number of its first line. Nil for a list with dots, and outside of a list.
  public let start: Int?
  public let isList: Bool
  public internal(set) var lines: [String]
}

public func textBlocks(_ text: String) -> [TextBlock] {
  var blocks: [TextBlock] = []
  var open = false
  for raw in text.split(separator: "\n", omittingEmptySubsequences: false) {
    let line = raw.trimmingCharacters(in: .whitespaces)
    if line.isEmpty {
      // Models put empty lines between the items of one list.
      if blocks.last?.isList != true { open = false }
      continue
    }
    // A mark whose words are still on their way.
    if line.wholeMatch(of: /[-*•]|#{1,6}|\d{1,3}[.)]/) != nil { continue }
    var (words, start, isList) = (line, Int?.none, false)
    if let item = line.wholeMatch(of: /(?:[-*•]|(\d{1,3})[.)])\s+(.*)/) {
      (words, start, isList) = (String(item.2), item.1.flatMap { Int($0) }, true)
    } else if let heading = line.wholeMatch(of: /#{1,6}\s+(.*)/) {
      words = "**\(heading.1)**"
    }
    if open, let last = blocks.last, last.isList == isList, (last.start == nil) == (start == nil) {
      blocks[blocks.count - 1].lines.append(words)
    } else {
      blocks.append(TextBlock(start: start, isList: isList, lines: [words]))
      open = true
    }
  }
  return blocks
}

/// Bold words and links of one line. It never loads a picture, because an address in an answer could
/// carry private words away.
public func styledLine(_ text: String) -> AttributedString {
  var line = AttributedString()
  var rest = text[...]
  func plain(_ words: Substring) { line += AttributedString(String(words)) }
  let marks = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/
  while let match = rest.firstMatch(of: marks) {
    plain(rest[..<match.range.lowerBound])
    if let bold = match.1 {
      var words = AttributedString(String(bold))
      #if canImport(Darwin)
        words.inlinePresentationIntent = .stronglyEmphasized
      #endif
      line += words
    } else if let code = match.2 {
      plain(code)
    } else if let name = match.3, let url = match.4.flatMap({ URL(string: String($0)) }),
      let host = url.host()
    {
      // Words can promise another place than the address, so the place is always said.
      var words = AttributedString(name == host ? host : "\(name) (\(host))")
      words.link = url
      line += words
    } else {
      plain(match.0)
    }
    rest = rest[match.range.upperBound...]
  }
  plain(rest)
  return line
}
