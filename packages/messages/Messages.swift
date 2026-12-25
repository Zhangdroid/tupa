import Foundation

/// The texts of an app in one language. The web app reads the same files, so a text is written and
/// translated once. A text can hold `{name}`, `{count, plural, =1 {…} one {…} other {…}}` and
/// `{word, select, rain {…} other {…}}`. `pieces` also reads tags, such as `<b>…</b>`.
public struct Messages: Sendable {
  public static let languages = ["en", "zh-Hans", "zh-Hant", "ja", "ko", "fr", "de", "es"]
  public let language: String
  private var texts: [String: String] = [:]

  /// `app` is the folder with the app's own messages. They add to the shared ones.
  public init(language: String, app: URL? = nil) throws {
    self.language = Self.languages.contains(language) ? language : Self.languages[0]
    let shared = Bundle.module.resourceURL ?? Bundle.module.bundleURL
    for folder in [shared, shared.appending(path: "assistant"), app].compactMap(\.self) {
      let file = folder.appending(path: self.language + ".json")
      add(try JSONDecoder().decode(Tree.self, from: Data(contentsOf: file)), at: "")
    }
  }

  private enum Tree: Decodable {
    case text(String)
    case group([String: Tree])
    init(from decoder: any Decoder) throws {
      let value = try decoder.singleValueContainer()
      if let text = try? value.decode(String.self) {
        self = .text(text)
      } else {
        self = .group(try value.decode([String: Tree].self))
      }
    }
  }
  private mutating func add(_ tree: Tree, at key: String) {
    switch tree {
    case .text(let text): texts[key] = text
    case .group(let group):
      for (name, child) in group { add(child, at: key.isEmpty ? name : key + "." + name) }
    }
  }

  /// A missing text shows its key, so it is noticed.
  public func callAsFunction(_ key: String, _ values: [String: any CustomStringConvertible] = [:])
    -> String
  {
    guard let text = texts[key] else { return key }
    return text.contains("{") ? format(text[...], values, number: nil) : text
  }

  /// A part of a text. A tag says what to show there, and may hold words of its own.
  public enum Piece: Hashable, Sendable {
    case text(String)
    case tag(String, String)
  }
  /// The same text with its tags. Only the text itself has tags, never the values in it.
  public func pieces(_ key: String, _ values: [String: any CustomStringConvertible] = [:])
    -> [Piece]
  {
    // Values are filled in first, because a tag can stand inside a choice. Until the tags are read,
    // a sign that no text uses stands in for a "<" from outside.
    let hidden = "\u{E000}"
    let safe = values.mapValues { $0.description.replacing("<", with: hidden) }
    var rest = format((texts[key] ?? key)[...], safe, number: nil)[...]
    func shown(_ text: Substring) -> String { String(text).replacing(hidden, with: "<") }
    var result: [Piece] = []
    while let start = rest.firstIndex(of: "<"), let end = rest[start...].firstIndex(of: ">") {
      let name = String(rest[rest.index(after: start)..<end])
      let inside = rest[rest.index(after: end)...]
      guard let close = inside.range(of: "</\(name)>") else { break }
      if start > rest.startIndex { result.append(.text(shown(rest[..<start]))) }
      result.append(.tag(name, shown(inside[..<close.lowerBound])))
      rest = inside[close.upperBound...]
    }
    if !rest.isEmpty { result.append(.text(shown(rest))) }
    return result
  }

  private func format(
    _ text: Substring, _ values: [String: any CustomStringConvertible], number: String?
  ) -> String {
    var result = ""
    var rest = text
    while let next = rest.first {
      if next == "#", let number {
        result += number
        rest.removeFirst()
      } else if next == "{", let end = Self.close(rest) {
        let parts = rest[rest.index(after: rest.startIndex)..<end]
          .split(separator: ",", maxSplits: 2).map { $0.drop(while: \.isWhitespace) }
        rest = rest[rest.index(after: end)...]
        let name = String(parts.first ?? "").trimmingCharacters(in: .whitespaces)
        if parts.count == 3, parts[1].hasPrefix("plural") {
          let count = values[name].flatMap { Double($0.description) } ?? 0
          // Half an hour between two clocks is not a whole number.
          let written = count == count.rounded() ? String(Int(count)) : String(count)
          // A large number is written the way the language does, such as 1,221.
          let shown =
            count == count.rounded()
            ? Int(count).formatted(.number.locale(Locale(identifier: language))) : written
          result += format(choose(parts[2], written), values, number: shown)
        } else if parts.count == 3, parts[1].hasPrefix("select") {
          let options = Self.options(parts[2])
          let chosen = options[values[name]?.description ?? ""] ?? options["other"] ?? ""
          result += format(chosen, values, number: number)
        } else {
          result += values[name]?.description ?? "{\(name)}"
        }
      } else {
        result.append(next)
        rest.removeFirst()
      }
    }
    return result
  }

  /// The brace that closes the one `text` starts with.
  private static func close(_ text: Substring) -> Substring.Index? {
    var depth = 0
    for index in text.indices {
      if text[index] == "{" { depth += 1 }
      if text[index] == "}" { depth -= 1 }
      if depth == 0 { return index }
    }
    return nil
  }

  private static func options(_ text: Substring) -> [String: Substring] {
    var found: [String: Substring] = [:]
    var rest = text
    while let start = rest.firstIndex(of: "{"), let end = close(rest[start...]) {
      let name = rest[..<start].trimmingCharacters(in: .whitespacesAndNewlines)
      found[name] = rest[rest.index(after: start)..<end]
      rest = rest[rest.index(after: end)...]
    }
    return found
  }

  private func choose(_ options: Substring, _ count: String) -> Substring {
    let found = Self.options(options)
    let one =
      switch language {
      case "en", "de", "es": count == "1"
      // In French, one and a half is still one.
      case "fr": (Double(count) ?? 2) < 2
      // Chinese, Japanese and Korean have a single form. Add the rule of a new language here.
      default: false
      }
    let category = one ? "one" : "other"
    return found["=\(count)"] ?? found[category] ?? found["other"] ?? ""
  }
}
