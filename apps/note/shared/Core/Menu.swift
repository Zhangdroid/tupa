import Foundation
import TupaMessages

/// What the menu behind `/` offers, in the order in which it stands there. The web app has the same one.
public enum MenuItem: String, CaseIterable, Sendable {
  case text
  case heading1 = "h1"
  case heading2 = "h2"
  case heading3 = "h3"
  case list, numbers
  case tasks = "boxes"
  case fold, quote, callout
  case divider = "line"
  case code, table
  case photo, thing, note
  case today, tomorrow

  /// What it is called, in the texts that the web app has too.
  public var key: String { self == .today || self == .tomorrow ? "common.\(self)" : "slash.\(rawValue)" }
  /// The first one of a group stands apart from the one above it.
  public var isFirst: Bool { self == .photo || self == .today }
  /// Someone may know the English name or the sign from another app.
  private var words: String {
    switch self {
    case .text: "text plain paragraph"
    case .heading1: "h1 title #"
    case .heading2: "h2 ##"
    case .heading3: "h3 ###"
    case .list: "list bullet point ul -"
    case .numbers: "numbered ol 1."
    case .tasks: "todo task checkbox []"
    case .fold: "toggle fold details >"
    case .quote: "quote >"
    case .callout: "callout note tip info"
    case .divider: "divider line hr ---"
    case .code: "code ```"
    case .table: "table grid |"
    case .photo: "photo image picture"
    case .thing: "record trip book tupa"
    case .note: "note page new"
    case .today: "today date"
    case .tomorrow: "tomorrow date"
    }
  }
  /// Those that fit what someone typed. A name that begins with it stands before one that holds it.
  public static func found(_ q: String, name: (MenuItem) -> String) -> [MenuItem] {
    let parts = parts(of: q)
    guard !parts.isEmpty else { return allCases }
    let whole = parts.joined(separator: " ")
    let some = allCases.filter { item in
      let all = folded(name(item) + " " + item.words)
      return parts.allSatisfy(all.contains)
    }
    let first = some.filter { item in
      folded(name(item)).hasPrefix(whole)
        || item.words.split(separator: " ").contains { $0.hasPrefix(whole) }
    }
    return first + some.filter { !first.contains($0) }
  }
}

/// The sign that opened the menu, and what was typed after it. `@` finds only records and days.
public struct MenuQuery: Hashable, Sendable {
  public let sign: Character
  public let words: String
  public init(sign: Character, words: String) { (self.sign, self.words) = (sign, words) }
  /// How much to take away once something is chosen.
  public var length: Int { 1 + words.utf16.count }

  /// The sign that a letter means which was just typed behind these words. An address, a date or “and/or” is
  /// typed as it is, and Chinese has no space before a name.
  public static func sign(_ typed: Character, after words: String) -> Character? {
    guard let sign = signs[typed] else { return nil }
    let isBlank = words.allSatisfy(\.isWhitespace)
    // What the key of the slash writes while Chinese is typed.
    if typed == "、" { return isBlank ? sign : nil }
    guard let before = words.last, !before.isWhitespace else { return sign }
    let isWide = before.isPunctuation || before.unicodeScalars.contains {
      (0x3040...0x9FFF).contains($0.value) || (0xAC00...0xD7AF).contains($0.value)
    }
    return sign == "@" && isWide ? sign : nil
  }
  private static let signs: [Character: Character] = [
    "/": "/", "／": "/", "、": "/", "@": "@", "＠": "@",
  ]
  /// What stands from the sign to the cursor, or nothing once it can be no name any more.
  public init?(typed: String) {
    guard let first = typed.first, let sign = Self.signs[first] else { return nil }
    let words = String(typed.dropFirst())
    if words.first?.isWhitespace == true || words.contains("\n") || words.count > 40 { return nil }
    self.init(sign: sign, words: words)
  }
}
