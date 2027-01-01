import Foundation

/// Something that broke in an app or in the server, counted. `packages/typescript/schemas/src/problems.ts`
/// says what it may hold.
public struct Problem: Codable, Hashable, Sendable, Identifiable {
  public struct Report: Codable, Hashable, Sendable {
    /// `server`, or the path of the app, such as `trip`. The app at the root is `home`.
    public var app: String
    public var platform: String
    public var version: String
    public var system: String
    public var kind: String
    public var name: String
    public var message: String?
    public var frames: [String]
    public var build: String?
  }
  public var id: String
  /// How it looked the last time.
  public var report: Report
  var firstAt: Double
  var lastAt: Double
  public var count: Int

  public var last: Date { Date(timeIntervalSince1970: lastAt / 1000) }

  /// The report as text, the same as `problemText` in the schema: what its owner sees before sending
  /// it, and exactly what is sent.
  public var text: String {
    let markers = ["crash": "stopped by itself", "hang": "stopped answering"]
    let day = { (time: Double) in
      Date(timeIntervalSince1970: time / 1000).formatted(.iso8601.year().month().day())
    }
    var lines = [
      "\(report.app) (\(report.platform)) \(markers[report.kind] ?? "had an error")",
      report.name + (report.message.map { ": " + $0 } ?? ""), "",
    ]
    lines += report.frames.map { "  " + $0 }
    if !report.frames.isEmpty { lines.append("") }
    lines += ["Version: \(report.version)", "System: \(report.system)"]
    if let build = report.build { lines.append("Build: \(build)") }
    lines.append("Times: \(count), from \(day(firstAt)) to \(day(lastAt))")
    return lines.joined(separator: "\n")
  }

  /// Where someone may post it. The words are in the address, and nothing is sent before they do.
  public var address: URL {
    var address = URLComponents(string: "https://github.com/Zhangdroid/tupa/issues/new")!
    address.queryItems = [
      .init(name: "title", value: "\(report.name) in \(report.app) (\(report.platform))"),
      .init(name: "body", value: "```\n\(text)\n```"),
    ]
    // A plus would arrive as a space, and places such as `Trip+0x1a2b3c` have one.
    address.percentEncodedQuery = address.percentEncodedQuery?.replacing("+", with: "%2B")
    return address.url!
  }
}

extension Words {
  /// Which app it was, and what it did.
  public func title(_ problem: Problem) -> String {
    let report = problem.report
    let app =
      report.platform == "server"
      ? t("server.problems.server")
      : report.app == "home" ? "Tupa" : appName("app." + report.app)
    let kind = ["crash", "hang"].contains(report.kind) ? report.kind : "error"
    return t("server.problems." + kind, ["app": app])
  }
  /// Where it was, when it happened last and how often.
  public func detail(_ problem: Problem) -> String {
    let platform = problem.report.platform
    let place =
      ["web", "ios", "android"].contains(platform) ? t("server.problems." + platform) : nil
    return [
      place, t("server.problems.last", ["when": ago(problem.last)]), "\(count(problem.count))×",
    ]
    .compactMap { $0 }.joined(separator: " · ")
  }
}

extension DataServer {
  private struct Problems: Decodable { var items: [Problem] }
  /// What went wrong lately, the last one first. Only the administrator gets an answer.
  public func problems() async throws -> [Problem] {
    let data = try await send("me/problems", "GET", nil, nil)
    do { return try JSONDecoder().decode(Problems.self, from: data).items } catch {
      throw DataFailure.invalid
    }
  }
  /// Takes one off the list, until it happens again.
  public func forget(_ problem: Problem) async throws {
    _ = try await send("me/problems/" + problem.id, "DELETE", nil, nil)
  }
}
