import Foundation
import TupaRecords
import TupaTime

/// As much as a title can hold on the server, with room for signs that take several bytes.
public let longestTitle = 300

/// What the record of a note holds. Without a title its first words name it, and follow when they change.
func payload(_ draft: Draft, _ when: Date) -> Payload {
  let own = String(draft.title.trimmingCharacters(in: .whitespacesAndNewlines).prefix(longestTitle))
  let first = own.isEmpty ? firstWords(draft.content) : own
  var payload: Payload = [
    "title": .string(first.isEmpty ? "…" : first), "content": .string(draft.content),
    "editedAt": .string(when.instant),
  ]
  if own.isEmpty { payload["untitled"] = true }
  return payload
}

@MainActor extension RecordStore {
  /// Keeps the note as it is now. The first time it makes the record. Returns its id.
  @discardableResult
  public func saveNote(_ id: String?, _ draft: Draft, now: Date = .now) throws -> String {
    let payload = payload(draft, now)
    guard let id else {
      return try write(home!, [.create(type: noteType, payload)])[0]
    }
    let unset = payload["untitled"] == nil ? ["untitled"] : []
    try write(home!, [.update(id: id, payload, unset: unset)])
    return id
  }
  public func setStar(_ id: String, _ star: Bool) throws {
    try write(home!, [star ? .update(id: id, ["star": true]) : .update(id: id, [:], unset: ["star"])])
  }
  public func removeNote(_ id: String) throws { try write(home!, [.remove(id: id)]) }
  public func restoreNote(_ id: String) throws { try write(home!, [.restore(id: id)]) }

  /// A photo from this device becomes one of the person's photos. The note only points to it.
  public func addPhoto(_ file: Data, _ more: Payload = [:]) throws -> Ref {
    let payload = more.merging(["mime": "image/jpeg"]) { $1 }
    let id = try write(home!, [.create(type: photoType, payload, file: file)])[0]
    return Ref(type: photoType, zoneId: home!, id: id)
  }
}

// MARK: Two devices

/// Of two devices that change one text without a connection, the server keeps the later text and may never
/// see the other one. Once everything is sent, this looks whether the words of this device are there or
/// among the earlier versions. If they are nowhere, they become a note of their own, so nobody loses a line.
/// Returns how many notes it made.
@MainActor public func rescue(
  _ store: RecordStore, _ kept: [String: Draft], wasSaid: (String, String) async throws -> Bool
) async throws -> Int {
  var made = 0
  for (id, draft) in kept {
    let note = store.records.first { $0.id == id }.flatMap(Note.init)
    guard let note, note.content != draft.content,
      !draft.content.allSatisfy(\.isWhitespace), try await !wasSaid(id, draft.content)
    else { continue }
    try store.saveNote(nil, draft)
    made += 1
  }
  return made
}

/// What a note said at one moment.
public struct Version: Identifiable, Hashable, Sendable {
  public let id: Int
  public let time: Date
  public let draft: Draft
  public init(id: Int, time: Date, draft: Draft) {
    (self.id, self.time, self.draft) = (id, time, draft)
  }
}
/// Every pause in the writing is kept, which is far more than anyone wants to read. Of the time that someone
/// wrote without leaving the note for long, the last one of each hour is enough. The newest comes first.
public func versions(of all: [Version]) -> [Version] {
  var versions: [Version] = []
  var before = Date.distantFuture
  for one in all {
    let isPause = before.timeIntervalSince(one.time) > 300
    before = one.time
    guard let after = versions.last else {
      versions.append(one)
      continue
    }
    if after.draft == one.draft { continue }
    if isPause || after.time.timeIntervalSince(one.time) >= 3600 { versions.append(one) }
  }
  return versions.filter { !$0.draft.isBlank }
}

// MARK: Sending

/// The note for people without Tupa: each record in it becomes words. `nameOf` gives nothing for a photo
/// that goes along.
private func outside(_ lines: [Line], _ nameOf: (Ref, String) -> String) -> [Line] {
  func words(_ runs: [Run]) -> [Run] {
    joined(
      runs.map { run in
        run.record.map { Run(nameOf($0, run.text), run.style) } ?? run
      })
  }
  return lines.map { line in
    var line = line
    line.runs = words(line.runs)
    if case .card(let ref) = line.kind { (line.kind, line.runs) = (.text, [Run(nameOf(ref, line.words))]) }
    if case .table(var table) = line.kind {
      table.rows = table.rows.map { $0.map(words) }
      line.kind = .table(table)
    }
    return line
  }
}

/// For a file, and for apps that read Markdown.
public func markdown(_ draft: Draft, nameOf: (Ref, String) -> String) -> String {
  let body = Writer.write(outside(Page(draft.content).lines, nameOf))
  return [draft.title.isEmpty ? "" : "# " + draft.title, body].filter { !$0.isEmpty }
    .joined(separator: "\n\n")
}

/// For a message, where a sign of Markdown would only be in the way.
public func message(_ draft: Draft, nameOf: (Ref, String) -> String) -> String {
  var text = draft.title
  var before: Line?
  for line in outside(Page(draft.content).lines, nameOf) {
    let indent = String(repeating: "   ", count: line.level)
    let words =
      switch line.kind {
      case .rule: "———"
      case .table(let table):
        table.rows.map { $0.map { $0.map(\.text).joined() }.joined(separator: "  |  ") }
          .joined(separator: "\n")
      case .point: "• " + line.words
      case .number(let number): "\(number). " + line.words
      case .task(let done): (done ? "☑ " : "☐ ") + line.words
      default: line.words
      }
    if words.isEmpty { continue }
    let isList = line.isItem && before?.isItem == true
    if !text.isEmpty { text += isList ? "\n" : "\n\n" }
    text += indent + words.replacing("\n", with: "\n" + indent)
    before = line
  }
  return text
}

/// A name that every system takes for a file.
public func fileName(_ title: String) -> String {
  let safe = title.map { "\\/:*?\"<>|".contains($0) || $0.isNewline ? " " : $0 }
  return String(
    String(safe).split(whereSeparator: \.isWhitespace).joined(separator: " ").drop { ". ".contains($0) }
      .prefix(80)
  ).trimmingCharacters(in: .whitespaces)
}
