import Foundation

/// A record that a note names. The note keeps only which one it is, and what it was called last.
public struct Ref: Hashable, Sendable {
  public let type: String
  public let zoneId: String
  public let id: String
  public init(type: String, zoneId: String, id: String) {
    (self.type, self.zoneId, self.id) = (type, zoneId, id)
  }

  /// The address in a Markdown link, such as `[Kyoto](tupa:tupa.trip/zone/id)`.
  public var address: String { "tupa:\(type)/\(zoneId)/\(id)" }
  public init?(address: String) {
    guard address.hasPrefix("tupa:") else { return nil }
    let parts = address.dropFirst(5).split(separator: "/", omittingEmptySubsequences: false)
    guard parts.count == 3, let first = parts[0].first, first.isLowercase, first.isASCII,
      parts[0].allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || "_.-".contains($0)) }),
      Self.isID(parts[1]), Self.isID(parts[2])
    else { return nil }
    self.init(type: String(parts[0]), zoneId: String(parts[1]), id: String(parts[2]))
  }
  private static func isID(_ text: Substring) -> Bool {
    let parts = text.split(separator: "-", omittingEmptySubsequences: false)
    return parts.map(\.count) == [8, 4, 4, 4, 12]
      && parts.allSatisfy { $0.allSatisfy { "0123456789abcdef".contains($0) } }
  }

  /// Every record that a text names, each once, in the order of the text.
  public static func all(in content: String) -> [Ref] {
    var found: [Ref] = []
    for part in content.components(separatedBy: "](tupa:").dropFirst() {
      guard let end = part.firstIndex(of: ")"), let ref = Ref(address: "tupa:" + part[..<end]),
        !found.contains(where: { $0.id == ref.id })
      else { continue }
      found.append(ref)
    }
    return found
  }
}

/// How words are written.
public struct Style: OptionSet, Hashable, Sendable {
  public let rawValue: Int
  public init(rawValue: Int) { self.rawValue = rawValue }
  public static let bold = Style(rawValue: 1)
  public static let italic = Style(rawValue: 2)
  public static let strike = Style(rawValue: 4)
  public static let code = Style(rawValue: 8)
}

/// Words of one look, or a record in the middle of a sentence. A `\n` in them begins a new line of the
/// same paragraph.
public struct Run: Hashable, Sendable {
  public var text: String
  public var style: Style
  public var link: String?
  /// `text` is then what the record was called when it was put in.
  public var record: Ref?
  public init(_ text: String, _ style: Style = [], link: String? = nil, record: Ref? = nil) {
    (self.text, self.style, self.link, self.record) = (text, style, link, record)
  }
}

/// Something that holds other lines: a quote, a callout or a fold. The words are those of the file, such as
/// `NOTE` and `FOLD`.
public struct Box: Hashable, Sendable {
  public enum Kind: Hashable, Sendable {
    case quote
    case callout(String)
    case fold(String)
  }
  /// Tells two of them that follow each other apart. It means nothing outside of one page.
  public var id: Int
  public var kind: Kind
  public init(id: Int, _ kind: Kind) { (self.id, self.kind) = (id, kind) }
  public var isFold: Bool { if case .fold = kind { true } else { false } }
}

public struct Table: Hashable, Sendable {
  public enum Side: String, Sendable { case left, center, right }
  /// The first row is the head, because Markdown knows no table without one.
  public var rows: [[[Run]]]
  public var sides: [Side?]
  public init(rows: [[[Run]]], sides: [Side?]) { (self.rows, self.sides) = (rows, sides) }
  public init(columns: Int, rows: Int) {
    self.init(
      rows: Array(repeating: Array(repeating: [], count: columns), count: rows),
      sides: Array(repeating: nil, count: columns))
  }
  public var width: Int { sides.count }
}

/// One paragraph of a page. A page is a plain row of them, and each says where it stands.
public struct Line: Hashable, Sendable {
  public enum Kind: Hashable, Sendable {
    case text
    case heading(Int)
    case point
    case number(Int)
    case task(Bool)
    /// The words that stay in sight when the fold is closed. It is the first line of its box.
    case title
    case code(String?)
    case rule
    case card(Ref)
    case table(Table)
    /// Markdown that this app can't show. It stays as it was written.
    case raw
  }
  public var kind: Kind
  /// How deep it stands in lists. The words below a point stand one deeper than the point.
  public var level: Int
  /// From the outermost to the innermost.
  public var boxes: [Box]
  public var runs: [Run]
  public init(_ kind: Kind = .text, level: Int = 0, boxes: [Box] = [], _ runs: [Run] = []) {
    (self.kind, self.level, self.boxes, self.runs) = (kind, level, boxes, runs)
  }

  public var words: String { runs.map(\.text).joined() }
  public var isItem: Bool {
    switch kind {
    case .point, .number, .task: true
    default: false
    }
  }
  /// Words of any look can stand in it.
  public var isProse: Bool {
    switch kind {
    case .text, .heading, .point, .number, .task, .title: true
    default: false
    }
  }
}
