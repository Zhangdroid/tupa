import Foundation
import TupaRecords

/// A note as another app wrote it.
public struct Brought: Hashable, Sendable {
  public var title: String
  public var content: String
  public var tags: [String] = []

  /// Reads a file of Bear, Obsidian, Notion, Apple Notes or any editor.
  public init(name: String, text: String) {
    func unquoted(_ words: some StringProtocol) -> String {
      let words = words.trimmingCharacters(in: .whitespaces)
      guard words.count > 1, let first = words.first, "\"'".contains(first), words.last == first
      else { return words }
      return String(words.dropFirst().dropLast())
    }
    var lines = (text.hasPrefix("\u{FEFF}") ? String(text.dropFirst()) : text)
      .replacing("\r\n", with: "\n").replacing("\r", with: "\n")
      .split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
    title = ""
    // Two lines across a page may also only be lines.
    if lines.first == "---", let end = lines.dropFirst().firstIndex(of: "---"),
      lines[1..<end].contains(where: { $0.prefixMatch(of: /\w[\w \-]*:/) != nil })
    {
      let head = lines[1..<end]
      title = unquoted(head.first { $0.hasPrefix("title:") }?.dropFirst(6) ?? "")
      if let at = head.firstIndex(where: { $0.hasPrefix("tags:") }) {
        let own = head[at].dropFirst(5).trimmingCharacters(in: .whitespaces)
          .trimmingCharacters(in: CharacterSet(charactersIn: "[]"))
        let below = head[(at + 1)...].map { $0.trimmingCharacters(in: .whitespaces) }
          .prefix { $0.hasPrefix("- ") }.map { String($0.dropFirst(2)) }
        tags = (own.split(separator: ",").map(String.init) + below).map(unquoted)
          .filter { !$0.isEmpty }
      }
      lines.removeSubrange(...end)
    }
    content = lines.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
    if let heading = content.prefixMatch(of: /# +([^\n]+?)(?: +#+)?(?:\n+|$)/),
      title.isEmpty || title == String(heading.1)
    {
      title = String(heading.1)
      content = String(content[heading.range.upperBound...])
    }
    if title.isEmpty {
      // Notion puts a long number behind every name.
      title = name.replacing(/\.[^.]+$/, with: "").replacing(/\ [0-9a-f]{32}$/, with: "")
    }
    title = String(title.trimmingCharacters(in: .whitespaces).prefix(longestTitle))
    content = content.trimmingCharacters(in: .whitespacesAndNewlines)
  }
}

/// Both ways in which notes point to a file beside them.
nonisolated(unsafe) private let picture =
  /!\[[^\]\n]*\]\(\s*<?([^)>\n]+?)>?(?:\s+"[^"\n]*")?\s*\)|!\[\[([^\]|\n]+)(?:\|[^\]\n]*)?\]\]/
private func base(_ path: Substring) -> String {
  let name = path.prefix { !"?#".contains($0) }.split(separator: "/").last.map(String.init) ?? ""
  return name.removingPercentEncoding ?? name
}
/// The names of the pictures that a text shows.
func pictures(in content: String) -> [String] {
  content.matches(of: picture).map { base($0.1 ?? $0.2 ?? "") }
}
/// Each picture becomes a card, so it goes on a line of its own.
func withPhotos(_ content: String, _ photos: [String: Ref]) -> String {
  content.replacing(picture) { found in
    photos[base(found.1 ?? found.2 ?? "")].map { "\n\n[…](\($0.address))\n\n" } ?? String(found.0)
  }
  .replacing(/[ \t]*\n\s*\n(\[…\]\(tupa:[^)]*\))\n\s*\n[ \t]*/) { "\n\n\($0.1)\n\n" }
  .trimmingCharacters(in: .whitespacesAndNewlines)
}

/// A file that someone chose.
public struct BroughtFile: Sendable {
  public let name: String
  public let data: Data
  public let changed: Date
  public init(name: String, data: Data, changed: Date) {
    (self.name, self.data, self.changed) = (name, data, changed)
  }
}
public struct BroughtNotes: Hashable, Sendable {
  public var ids: [String] = []
  /// Those that are here already, word for word.
  public var known = 0
  public var failed = 0
}

@MainActor extension RecordStore {
  /// Makes a note of every text and a photo of every picture in one of them. `addPicture` gives the photo.
  public func bring(_ files: [BroughtFile], addPicture: (Data) async throws -> Ref) async
    -> BroughtNotes
  {
    let texts = files.filter { $0.name.firstMatch(of: /(?i)\.(md|markdown|txt)$/) != nil }
    let images = Dictionary(files.map { ($0.name, $0) }) { a, _ in a }
    var added: [String: Ref] = [:]
    var here = Set(records.compactMap(Note.init).map { Draft(title: $0.title, content: $0.content) })
    var result = BroughtNotes()
    var waiting: [Write] = []
    func keep() async {
      let some = waiting
      waiting = []
      if some.isEmpty { return }
      if let ids = try? write(home!, some) {
        result.ids += ids
      } else {
        // One was refused, and with it all of them.
        for one in some {
          if let ids = try? write(home!, [one]) { result.ids += ids } else { result.failed += 1 }
        }
      }
      await Task.yield()
    }
    for file in texts {
      guard let text = String(data: file.data, encoding: .utf8)
        ?? String(data: file.data, encoding: .utf16)
      else {
        result.failed += 1
        continue
      }
      let brought = Brought(name: file.name, text: text)
      for name in pictures(in: brought.content) where added[name] == nil {
        if let image = images[name] { added[name] = try? await addPicture(image.data) }
      }
      let draft = Draft(title: brought.title, content: withPhotos(brought.content, added))
      guard here.insert(draft).inserted else {
        result.known += 1
        continue
      }
      var fields = payload(draft, file.changed)
      if !brought.tags.isEmpty { fields["tags"] = .array(brought.tags.map(JSON.string)) }
      waiting.append(.create(type: noteType, fields))
      // Every write shows on all screens, so a thousand notes come in a few of them.
      if waiting.count == 50 { await keep() }
    }
    await keep()
    return result
  }
}
