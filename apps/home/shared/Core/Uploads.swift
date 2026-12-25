import Foundation
import Observation
import TupaRecords

/// Sends files a few at a time, and keeps each on this device until the server has it.
@MainActor @Observable public final class Uploads {
  /// `large` is more than the server takes, `unreadable` a file that is gone from the device, and
  /// `empty` one without a single byte, such as a scan that went wrong.
  public enum Reason: String, Sendable { case large, empty, unreadable, refused }
  public struct Failure: Hashable, Sendable, Identifiable {
    public var id: String
    public var name: String
    public var reason: Reason
  }
  /// Why nothing moves. `offline` goes on by itself.
  public enum Stop: String, Sendable { case offline, full, signedOut }
  /// What a photo says about itself.
  public struct Camera: Sendable {
    public var payload: Payload
    /// A small copy of the picture, at most 64 KB.
    public var thumbnail: Data?
    public init(payload: Payload = [:], thumbnail: Data? = nil) {
      (self.payload, self.thumbnail) = (payload, thumbnail)
    }
  }

  private struct Waiting: Codable, Identifiable {
    var id = uuid7()
    var op = uuid7()
    var name: String
    var size: Int
    var refused = false
  }

  /// Of this round, which starts with `begin` or with a retry.
  public private(set) var added = 0
  /// Files that were on the server before.
  public private(set) var known = 0
  /// The name of the last of those.
  public private(set) var knownName: String?
  /// The records of the added ones, to take exactly those back.
  public private(set) var fresh: [String] = []
  /// What kinds of records those are, to say who can open them.
  public private(set) var types: Set<String> = []
  public private(set) var failures: [Failure] = []
  public private(set) var stopped: Stop?
  /// Counts everything that has changed on the server, for the lists beside it.
  public private(set) var changes = 0
  /// The largest file that the server takes.
  public private(set) var limit: Int?
  private var open: [Waiting] = []
  public var waiting: Int { open.count }
  public var bytes: Int { open.reduce(0) { $0 + $1.size } }

  @ObservationIgnored private let folder: URL
  @ObservationIgnored private let zone: String
  @ObservationIgnored private let server: DataServer
  @ObservationIgnored private let look: @Sendable (Data) async -> Camera
  @ObservationIgnored private let pauses: [Duration]
  @ObservationIgnored private var queue: [Waiting] = []
  @ObservationIgnored private var refused: [String: Waiting] = [:]
  @ObservationIgnored private var tries: [String: Int] = [:]
  @ObservationIgnored private var running = 0
  @ObservationIgnored private var pause = 0
  @ObservationIgnored private var timer: Task<Void, Never>?
  @ObservationIgnored private var isClosed = false

  /// `folder` belongs to one person on one server, and `zone` is where their own things are. `look`
  /// reads the notes of the camera and makes the small copy.
  public init(
    folder: URL, zone: String, server: DataServer,
    pauses: [Duration] = [.seconds(3), .seconds(10), .seconds(30), .seconds(60)],
    look: @escaping @Sendable (Data) async -> Camera
  ) throws {
    (self.folder, self.zone, self.server) = (folder, zone, server)
    (self.pauses, self.look) = (pauses, look)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    var folder = folder
    // The original is still in the photo library, so a backup need not hold it twice.
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try? folder.setResourceValues(values)
    let files =
      (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil))
      ?? []
    let left = files.filter { $0.pathExtension == "json" }
      .compactMap { try? JSONDecoder().decode(Waiting.self, from: Data(contentsOf: $0)) }
      .sorted { $0.id < $1.id }
    for item in left where item.refused {
      refused[item.id] = item
      failures.append(Failure(id: item.id, name: item.name, reason: .refused))
    }
    open = left.filter { !$0.refused }
    queue = open
  }

  private func file(_ item: Waiting) -> URL { folder.appending(path: item.id) }
  private func note(_ item: Waiting) -> URL { folder.appending(path: item.id + ".json") }

  /// Starts a new count, unless files of the last round still wait. Call it once for everything that
  /// was chosen together: the first file can be on the server before the second one is read.
  public func begin() {
    if open.isEmpty { (added, known, knownName, fresh, types) = (0, 0, nil, [], []) }
  }

  /// Takes a file over. It is moved when it can be, so give a copy of what must stay.
  public func add(_ source: URL, name: String) throws {
    let size = try FileManager.default.attributesOfItem(atPath: source.path)[.size] as? Int ?? 0
    let item = Waiting(name: name, size: size)
    // The note comes last. Without it the file is nothing, and a crash leaves no half upload.
    try FileManager.default.moveItem(at: source, to: file(item))
    try JSONEncoder().encode(item).write(to: note(item), options: .atomic)
    open.append(item)
    queue.append(item)
    next()
  }

  /// A photo that could not be read from the library.
  public func miss(_ name: String) {
    failures.append(Failure(id: uuid7(), name: name, reason: .unreadable))
  }

  /// Goes on now, such as when the app comes back.
  public func resume() {
    guard !isClosed else { return }
    timer?.cancel()
    stopped = nil
    next()
  }
  /// Someone else signed in. The files stay for the person they belong to.
  public func close() {
    isClosed = true
    timer?.cancel()
  }

  public func retry() {
    let items = refused.values.sorted { $0.id < $1.id }
    (refused, failures) = ([:], [])
    begin()
    for var item in items {
      item.refused = false
      try? JSONEncoder().encode(item).write(to: note(item), options: .atomic)
      open.append(item)
      queue.append(item)
    }
    resume()
  }
  /// Takes the failed ones off the list. The photo library keeps its own.
  public func dismiss() {
    for item in refused.values { erase(item) }
    (refused, failures) = ([:], [])
  }

  /// Puts what a round has added into the bin. What was there before stays.
  public func undo(_ records: [String]) async throws {
    defer { changes += 1 }
    for id in records {
      try await server.create(
        ["op": .string(uuid7()), "id": .string(id), "deleted": true], zone: zone)
    }
  }

  private func erase(_ item: Waiting) {
    try? FileManager.default.removeItem(at: note(item))
    try? FileManager.default.removeItem(at: file(item))
  }
  private func leave(_ item: Waiting) {
    tries[item.id] = nil
    open.removeAll { $0.id == item.id }
  }
  private func finish(_ item: Waiting, fresh record: String?, _ type: String) {
    erase(item)
    leave(item)
    guard let record else {
      (known, knownName) = (known + 1, item.name)
      return
    }
    fresh.append(record)
    types.insert(type)
    (added, changes) = (added + 1, changes + 1)
  }
  private func fail(_ item: Waiting, _ reason: Reason) {
    if reason == .refused {
      var item = item
      item.refused = true
      try? JSONEncoder().encode(item).write(to: note(item), options: .atomic)
      refused[item.id] = item
    } else {
      erase(item)
    }
    leave(item)
    failures.append(Failure(id: item.id, name: item.name, reason: reason))
  }

  private func next() {
    while running < 2, stopped == nil, !isClosed, !queue.isEmpty {
      running += 1
      let item = queue.removeFirst()
      Task {
        await work(item)
        running -= 1
        next()
      }
    }
  }

  private func work(_ item: Waiting) async {
    do {
      try await send(item)
      pause = 0
    } catch {
      if isClosed { return }
      switch error as? DataFailure {
      case .refused(_, "quota_exceeded"): wait(.full)
      case .signedOut: wait(.signedOut)
      case .offline, .refused(429, _): wait(.offline)
      case .refused(413, _): return fail(item, .large)
      case .refused(let status, let code):
        let count = tries[item.id, default: 0] + 1
        tries[item.id] = count
        // The same file twice in one round. The next look finds the first one.
        let isTwin = code == "duplicate_source"
        if count >= 3 || (status < 500 && !isTwin) { return fail(item, .refused) }
        if !isTwin { wait(.offline) }
      case .invalid, nil: return fail(item, .refused)
      }
      queue.insert(item, at: 0)
    }
  }

  private func wait(_ reason: Stop) {
    // Several of them fail together, and the first one has said why.
    guard stopped == nil else { return }
    stopped = reason
    guard reason == .offline else { return }
    let time = pauses[min(pause, pauses.count - 1)]
    pause += 1
    timer = Task { [weak self] in
      try? await Task.sleep(for: time)
      if !Task.isCancelled { self?.resume() }
    }
  }

  private func send(_ item: Waiting) async throws {
    if limit == nil { limit = try await server.uploadLimit() }
    if item.size > limit! { return fail(item, .large) }
    if item.size == 0 { return fail(item, .empty) }
    let place = file(item)
    let read = await Task.detached { () -> (data: Data, hash: String)? in
      guard let data = try? Data(contentsOf: place, options: .mappedIfSafe) else { return nil }
      return (data, sha256(data))
    }.value
    guard let (data, hash) = read else { return fail(item, .unreadable) }
    let mime = sniff(data) ?? Formats.shared.mime(ofName: item.name)
    let type = Formats.shared.type(of: mime)
    // One name for the same bytes, so that the same photos can be chosen again.
    let source = "upload:" + hash
    if let before = try await server.find(source: source, zone: zone),
      before.id != item.id
    {
      if before.deleted {
        try await server.create(
          ["op": .string(item.op), "id": .string(before.id), "deleted": false], zone: zone)
      }
      return finish(item, fresh: before.deleted ? before.id : nil, before.type)
    }
    guard !isClosed else { throw CancellationError() }
    try await server.upload(data, as: hash, zone: zone)
    let title = item.name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(1024)
    var payload: Payload = [
      "title": .string(title.isEmpty ? "File" : String(title)), "assetId": .string(hash),
    ]
    if let mime { payload["mime"] = .string(mime) }
    if type == .photo {
      let camera = await look(data)
      payload.merge(camera.payload) { mine, _ in mine }
      // Without the small copy, any browser with the page open makes it later.
      if let small = camera.thumbnail {
        try? await server.keep(thumbnail: small, of: hash, zone: zone)
      }
    }
    try await server.create(
      [
        "op": .string(item.op), "id": .string(item.id), "type": .string(type.rawValue),
        "source": .string(source), "patch": .object(payload),
      ], zone: zone)
    finish(item, fresh: item.id, type.rawValue)
  }
}

extension DataServer {
  func uploadLimit() async throws -> Int {
    let data = try await send("assets/capabilities", "GET", nil, nil)
    let answer = try? JSONDecoder().decode(JSON.self, from: data)
    guard let limit = answer?["directMaxBytes"]?.int else { throw DataFailure.invalid }
    return limit
  }
  /// The record of the same file, whatever kind it was given, also a deleted one.
  func find(source: String, type: FileType? = nil, zone: String) async throws -> Record? {
    struct Answer: Decodable { let items: [Record] }
    for deleted in ["0", "1"] {
      let only = type.map { "&type=" + $0.rawValue } ?? ""
      let path = "records?source=\(source)&deleted=\(deleted)" + only
      let data = try await send(path, "GET", zone, nil)
      guard let answer = try? JSONDecoder().decode(Answer.self, from: data) else {
        throw DataFailure.invalid
      }
      if let found = answer.items.first { return found }
    }
    return nil
  }
  func upload(_ data: Data, as hash: String, zone: String) async throws {
    _ = try await send("assets/" + hash, "PUT", zone, data)
  }
  func create(_ operation: Payload, zone: String) async throws {
    let body = try JSONEncoder().encode(["operations": [JSON.object(operation)]])
    _ = try await send("sync", "POST", zone, body)
  }
}

/// When and where a photo was taken, from the notes of its camera as they stand there.
public enum CameraNotes {
  /// `day` and `time` as in `2026:10:04 17:12:00`. `offset` is `+09:00` where the camera wrote it.
  /// `satellites` is the same moment in UTC, which gives away the time zone of the place.
  public static func takenAt(
    _ text: String?, offset: String?, satellites: String? = nil, home: TimeZone = .current
  ) -> String? {
    guard let text, let match = text.wholeMatch(of: /(\d{4}):(\d\d):(\d\d) (\d\d:\d\d:\d\d).*/)
    else {
      return nil
    }
    let wall = "\(match.1)-\(match.2)-\(match.3)T\(match.4)"
    guard let asUTC = try? Date(wall + "Z", strategy: .iso8601) else { return nil }
    if let offset, offset.wholeMatch(of: /[+-]\d\d:\d\d/) != nil { return wall + offset }
    if let satellites, let utc = try? Date(satellites, strategy: .iso8601) {
      let away = Int((asUTC.timeIntervalSince(utc) / 900).rounded()) * 15
      if abs(away) <= 14 * 60 { return wall + written(away) }
    }
    // Without any sign, the photo was most likely taken where this person lives.
    return wall + written(home.secondsFromGMT(for: asUTC) / 60)
  }
  private static func written(_ minutes: Int) -> String {
    let size = abs(minutes)
    return (minutes < 0 ? "-" : "+") + String(format: "%02d:%02d", size / 60, size % 60)
  }
  /// A camera that has not found its place yet writes 0, 0.
  public static func location(_ lat: Double?, _ lng: Double?) -> JSON? {
    guard let lat, let lng, lat != 0 || lng != 0, abs(lat) <= 90, abs(lng) <= 180 else {
      return nil
    }
    return ["lat": .double(lat), "lng": .double(lng)]
  }
}
