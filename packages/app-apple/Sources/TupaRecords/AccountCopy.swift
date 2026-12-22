import Foundation

#if canImport(CryptoKit)
  import CryptoKit

  /// Saves everything in an account as one ZIP file in a temporary folder of its own. It is the same
  /// copy that the web makes, with a folder in the archive format for each space.
  /// `scripts/ops/archive.mjs` checks and restores such a folder.
  @concurrent public func saveAccountCopy(from server: any RecordServer, named name: String)
    async throws -> URL
  {
    let files = FileManager.default
    let place = files.temporaryDirectory.appending(path: UUID().uuidString)
    let folder = place.appending(path: name, directoryHint: .isDirectory)
    do {
      try files.createDirectory(at: folder, withIntermediateDirectories: true)
      try await writeAccount(from: server, to: folder) {
        SHA256.hash(data: $0).map { String(format: "%02x", $0) }.joined()
      }
      // The system hands out a folder for upload as a ZIP file, and takes it back afterwards.
      let result = place.appending(path: name + ".zip")
      var (refusal, failure): (NSError?, (any Error)?)
      NSFileCoordinator().coordinate(
        readingItemAt: folder, options: .forUploading, error: &refusal
      ) { zip in
        do { try files.moveItem(at: zip, to: result) } catch { failure = error }
      }
      if let problem = refusal ?? failure { throw problem }
      try files.removeItem(at: folder)
      return result
    } catch {
      try? files.removeItem(at: place)
      throw error
    }
  }
#endif

private let about = """
  This is everything that was in your Tupa account.

  zones.json names your spaces. Each folder in zones is one of them:

    records.ndjson  one record on each line, as JSON. Deleted ones are marked.
    assets          your original files, named by their SHA-256.
    manifest.json   the number of records and the checksums.

  Each folder is a Tupa archive. It can be checked and restored to another server
  with the archive command: https://github.com/Zhangdroid/tupa/blob/main/docs/operate/cloud-archive.md

  The files are not encrypted, so keep them in a private place.

  """

private struct Spaces: Decodable {
  struct Item: Codable { let id: String, name: String }
  let items: [Item]
}
private struct Asset: Codable { let hash: String, size: Int }
private struct Manifest: Encodable {
  struct Records: Encodable { let count: Int, sha256: String }
  let format = "tupa.cloud.archive"
  let version = 1
  let exportedAt: String
  let zoneId: String
  let cursor: Int
  let records: Records
  let assets: [Asset]
}

/// `sha256` is a parameter, because only Apple's systems bring one.
func writeAccount(
  from server: any RecordServer, to folder: URL, now: Date = .now, sha256: (Data) -> String
) async throws {
  func get<Answer: Decodable>(_ path: String, _ zone: String? = nil) async throws -> Answer {
    let data = try await server.send(path, method: "GET", zone: zone, body: nil)
    do { return try JSONDecoder().decode(Answer.self, from: data) } catch {
      throw ServerFailure.invalid
    }
  }
  let encoder = JSONEncoder()
  encoder.outputFormatting = [.withoutEscapingSlashes, .sortedKeys]

  let spaces: Spaces = try await get("zones")
  try Data(about.utf8).write(to: folder.appending(path: "README.txt"))
  try encoder.encode(spaces.items).write(to: folder.appending(path: "zones.json"))

  for id in spaces.items.map(\.id) {
    // The id becomes a folder name.
    guard UUID(uuidString: id) != nil else { throw ServerFailure.invalid }
    // The feed tells a record again for every change, and the last one counts. JSON keeps the
    // fields that this version does not know.
    var (records, order): ([String: JSON], [String]) = ([:], [])
    var cursor = 0
    var more = true
    while more {
      let page: JSON = try await get("sync?cursor=\(cursor)&limit=50", id)
      guard let items = page["items"]?.array, let next = page["cursor"]?.int,
        let hasMore = page["hasMore"]?.bool, !hasMore || next > cursor
      else { throw ServerFailure.invalid }
      for item in items {
        guard let record = item["record"], let key = record["id"]?.string else {
          throw ServerFailure.invalid
        }
        if records.updateValue(record, forKey: key) == nil { order.append(key) }
      }
      (cursor, more) = (next, hasMore)
    }

    struct Listing: Decodable { let items: [Asset], next: String? }
    var assets: [Asset] = []
    var after: String?
    repeat {
      let page: Listing = try await get(after.map { "assets?after=" + $0 } ?? "assets", id)
      assets += page.items
      guard page.next == nil || page.next != after else { throw ServerFailure.invalid }
      after = page.next
    } while after != nil
    if records.isEmpty, assets.isEmpty { continue }

    let zone = folder.appending(path: "zones/" + id, directoryHint: .isDirectory)
    let originals = zone.appending(path: "assets", directoryHint: .isDirectory)
    try FileManager.default.createDirectory(at: originals, withIntermediateDirectories: true)
    var lines = Data()
    for key in order {
      lines += try encoder.encode(records[key]!)
      lines.append(UInt8(ascii: "\n"))
    }
    try lines.write(to: zone.appending(path: "records.ndjson"))
    for asset in assets {
      let data = try await server.send("assets/" + asset.hash, method: "GET", zone: id, body: nil)
      // The name is safe once it is the checksum of what it names.
      guard data.count == asset.size, sha256(data) == asset.hash else { throw ServerFailure.invalid }
      try data.write(to: originals.appending(path: asset.hash))
    }
    let manifest = Manifest(
      exportedAt: now.formatted(Date.ISO8601FormatStyle(includingFractionalSeconds: true)),
      zoneId: id, cursor: cursor,
      records: .init(count: records.count, sha256: sha256(lines)), assets: assets)
    try encoder.encode(manifest).write(to: zone.appending(path: "manifest.json"))
  }
}
