import Foundation

/// The texts of an app in one language. The web app reads the same files, so a text is written and
/// translated once. A text can hold `{name}` and `{count, plural, =1 {…} one {…} other {…}}`.
public struct Messages: Sendable {
  public static let languages = ["en", "zh-Hans"]
  public let language: String
  private var texts: [String: String] = [:]

  /// `app` is the folder with the app's own messages. They add to the shared ones.
  public init(language: String, app: URL? = nil) throws {
    self.language = Self.languages.contains(language) ? language : Self.languages[0]
    for folder in [Bundle.module.resourceURL ?? Bundle.module.bundleURL, app].compactMap(\.self) {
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

  private func format(
    _ text: Substring, _ values: [String: any CustomStringConvertible], number: Int?
  ) -> String {
    var result = ""
    var rest = text
    while let next = rest.first {
      if next == "#", let number {
        result += String(number)
        rest.removeFirst()
      } else if next == "{", let end = Self.close(rest) {
        let parts = rest[rest.index(after: rest.startIndex)..<end]
          .split(separator: ",", maxSplits: 2).map { $0.drop(while: \.isWhitespace) }
        rest = rest[rest.index(after: end)...]
        let name = String(parts.first ?? "").trimmingCharacters(in: .whitespaces)
        if parts.count == 3, parts[1].hasPrefix("plural") {
          let count = values[name] as? Int ?? 0
          result += format(choose(parts[2], count), values, number: count)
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

  private func choose(_ options: Substring, _ count: Int) -> Substring {
    var found: [String: Substring] = [:]
    var rest = options
    while let start = rest.firstIndex(of: "{"), let end = Self.close(rest[start...]) {
      let name = rest[..<start].trimmingCharacters(in: .whitespacesAndNewlines)
      found[name] = rest[rest.index(after: start)..<end]
      rest = rest[rest.index(after: end)...]
    }
    // English has one and other. Chinese has only other. Add the rules of a new language here.
    let category = language == "en" && count == 1 ? "one" : "other"
    return found["=\(count)"] ?? found[category] ?? found["other"] ?? ""
  }
}
