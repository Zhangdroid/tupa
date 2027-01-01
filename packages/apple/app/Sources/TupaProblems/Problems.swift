import Foundation

/// What broke in the app, as `packages/typescript/schemas/src/problems.ts` describes it. It says where in the
/// code, never what someone was doing: the words of an error stay out, because they can quote a person.
public struct ProblemReport: Codable, Sendable, Equatable {
  public enum Kind: String, Codable, Sendable { case crash, hang, error }
  public var app, version, system: String
  public var kind: Kind
  /// Such as `SIGSEGV`.
  public var name: String
  public var frames: [String]
  /// The number of the file with the names of functions that belongs to `frames`.
  public var build: String?
  public var at: Int
  public var count = 1
  private var platform = "ios"
  private var message: String?

  public init(
    app: String, version: String, system: String, kind: Kind, name: String, stack: CallStack,
    at: Date
  ) {
    (self.app, self.kind) = (app, kind)
    self.version = plain(version, or: "unknown")
    self.system = plain(system, or: "iOS")
    self.name = name
    (frames, build) = (stack.frames, stack.build)
    self.at = Int(at.timeIntervalSince1970 * 1000)
  }

  public func encode(to encoder: any Encoder) throws {
    var values = encoder.container(keyedBy: CodingKeys.self)
    try values.encode(app, forKey: .app)
    try values.encode(platform, forKey: .platform)
    try values.encode(version, forKey: .version)
    try values.encode(system, forKey: .system)
    try values.encode(kind, forKey: .kind)
    try values.encode(name, forKey: .name)
    // The server wants to see that there is none.
    try values.encodeNil(forKey: .message)
    try values.encode(frames, forKey: .frames)
    try values.encodeIfPresent(build, forKey: .build)
    try values.encode(at, forKey: .at)
    try values.encode(count, forKey: .count)
  }

  func isSame(as other: ProblemReport) -> Bool {
    kind == other.kind && name == other.name && build == other.build
      && frames.prefix(5) == other.frames.prefix(5)
  }
}

private func plain(_ text: String, or other: String) -> String {
  let kept = String(text.prefix(60)).replacing(/[^A-Za-z0-9_.,+() -]/, with: "-")
  return kept.isEmpty ? other : kept
}

/// The name of the signal that ended an app.
public func nameOf(signal: Int?) -> String {
  let names = [
    4: "SIGILL", 5: "SIGTRAP", 6: "SIGABRT", 8: "SIGFPE", 9: "SIGKILL", 10: "SIGBUS", 11: "SIGSEGV",
  ]
  guard let signal else { return "Crash" }
  return names[signal] ?? "Signal \(signal)"
}

/// The places in the code that MetricKit wrote down, from its JSON. A phone knows no names of
/// functions, so a place is a file and a distance, such as `Trip+0x1a2b3c`. `scripts/ops/read-crash.mjs`
/// finds the names.
public struct CallStack: Sendable, Equatable {
  public var frames: [String] = []
  public var build: String?

  private struct Tree: Decodable {
    struct Thread: Decodable {
      let threadAttributed: Bool?
      let callStackRootFrames: [Frame]?
    }
    let callStacks: [Thread]?
  }
  private final class Frame: Decodable {
    let binaryUUID, binaryName: String?
    let offsetIntoBinaryTextSegment: Int?
    let subFrames: [Frame]?
  }

  /// `binary` is the file of the app itself. Its number says which build it was.
  public init(json: Data, binary: String) {
    guard let threads = (try? JSONDecoder().decode(Tree.self, from: json))?.callStacks else {
      return
    }
    // The thread that broke. A phone that does not say which gives only that one.
    let thread = threads.first { $0.threadAttributed == true } ?? threads.first
    var next = thread?.callStackRootFrames?.first
    while let frame = next, frames.count < 20 {
      let name = frame.binaryName ?? "?"
      if name == binary, build == nil { build = frame.binaryUUID }
      let place = String(max(0, frame.offsetIntoBinaryTextSegment ?? 0), radix: 16)
      frames.append(
        String(name.prefix(100)).replacing(/[^A-Za-z0-9_.+-]/, with: "?") + "+0x" + place)
      next = frame.subFrames?.first
    }
  }
}

/// Keeps reports in a file until the server has them. One fault is one report with a number.
public actor ProblemBox {
  private struct Kept: Codable {
    var items: [ProblemReport] = []
    /// Nothing is sent before.
    var next = Date.distantPast
  }
  private struct Letter: Encodable { let items: [ProblemReport] }
  private let file: URL
  private let now: @Sendable () -> Date

  public init(_ file: URL, now: @escaping @Sendable () -> Date = { Date() }) {
    (self.file, self.now) = (file, now)
  }

  private func read() -> Kept {
    (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode(Kept.self, from: $0) }
      ?? Kept()
  }
  /// A full disk is no reason to break as well.
  private func write(_ kept: Kept) {
    try? FileManager.default.createDirectory(
      at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
    try? JSONEncoder().encode(kept).write(to: file, options: .atomic)
  }

  public func keep(_ report: ProblemReport) {
    var kept = read()
    if let index = kept.items.firstIndex(where: report.isSame) {
      var report = report
      report.count = min(1000, kept.items[index].count + report.count)
      kept.items[index] = report
    } else if kept.items.count < 20 {
      kept.items.append(report)
    }
    write(kept)
  }

  /// `post` says whether the server is done with them, also when it refused them for good. At most
  /// once in ten minutes, and once in an hour while the server does not take them.
  public func send(_ post: @Sendable (Data) async -> Bool) async {
    var kept = read()
    guard !kept.items.isEmpty, kept.next <= now() else { return }
    // Before the request, so an app that ends meanwhile does not ask again at once.
    kept.next = now() + 3600
    write(kept)
    var size = 0
    // The server takes 16 KB.
    let items = Array(
      kept.items.prefix {
        size += ((try? JSONEncoder().encode($0).count) ?? 0) + 1
        return size < 14_000
      })
    guard let letter = try? JSONEncoder().encode(Letter(items: items)), await post(letter) else {
      return
    }
    // Something may have been counted meanwhile.
    kept = read()
    kept.items = kept.items.compactMap { one in
      var one = one
      one.count -= items.first(where: one.isSame)?.count ?? 0
      return one.count > 0 ? one : nil
    }
    kept.next = now() + 600
    write(kept)
  }
}
