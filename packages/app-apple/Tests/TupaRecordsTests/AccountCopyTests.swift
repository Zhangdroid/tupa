import Foundation
import Testing

@testable import TupaRecords

private let zone = "01900000-0000-7000-8000-000000000001"
private let empty = "01900000-0000-7000-8000-000000000002"

private struct OneAccount: RecordServer {
  var file = Data("photo".utf8)
  var hash = "5-photo"
  func send(_ path: String, method: String, zone id: String?, body: Data?) async throws -> Data {
    func entry(_ name: String, _ title: String) -> String {
      #"{"seq":1,"record":{"id":"\#(name)","payload":{"title":"\#(title)","price":0.1},"new":null}}"#
    }
    let answer = switch (path, id) {
    case ("zones", nil):
      #"{"items":[{"id":"\#(zone)","name":"Trip","more":1},{"id":"\#(empty)","name":"Empty"}]}"#
    case ("sync?cursor=0&limit=50", zone):
      #"{"items":[\#(entry("a", "Old")),\#(entry("b", "B"))],"cursor":2,"hasMore":true}"#
    case ("sync?cursor=2&limit=50", zone):
      #"{"items":[\#(entry("a", "A/1"))],"cursor":3,"hasMore":false}"#
    case ("assets", zone): #"{"items":[{"hash":"\#(hash)","size":5}]}"#
    case ("assets/" + hash, zone): String(decoding: file, as: UTF8.self)
    case ("assets", empty): #"{"items":[]}"#
    case (_, empty): #"{"items":[],"cursor":0,"hasMore":false}"#
    default: throw ServerFailure.refused(status: 404)
    }
    return Data(answer.utf8)
  }
}
/// The SHA-256 of "photo".
private let photoHash = "55c64d0fcd6f9d5f7c828093857e3fdfda68478bb4e9bd24d481ef391c7804e8"
/// Stands in for a checksum.
private func mark(_ data: Data) -> String {
  "\(data.count)-" + String(decoding: data.prefix(5), as: UTF8.self)
}

struct AccountCopyTests {
  private let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
  init() throws {
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
  }
  private func read(_ path: String) throws -> String {
    try String(contentsOf: folder.appending(path: path), encoding: .utf8)
  }

  @Test func keepsTheLastOfEachRecordAndEveryFile() async throws {
    try await writeAccount(from: OneAccount(), to: folder, sha256: mark)
    let lines = try read("zones/\(zone)/records.ndjson")
    #expect(
      lines == #"""
        {"id":"a","new":null,"payload":{"price":0.1,"title":"A/1"}}
        {"id":"b","new":null,"payload":{"price":0.1,"title":"B"}}

        """#)
    #expect(try read("zones/\(zone)/assets/5-photo") == "photo")
    let manifest = try JSONDecoder().decode(
      JSON.self, from: Data(read("zones/\(zone)/manifest.json").utf8))
    #expect(manifest["records"] == ["count": 2, "sha256": .string(mark(Data(lines.utf8)))])
    #expect(manifest["cursor"] == 3 && manifest["zoneId"] == .string(zone))
    #expect(manifest["format"] == "tupa.cloud.archive")
    #expect(!FileManager.default.fileExists(atPath: folder.appending(path: "zones/" + empty).path))
  }

  @Test func refusesADamagedFile() async throws {
    await #expect(throws: ServerFailure.invalid) {
      try await writeAccount(from: OneAccount(file: Data("other".utf8)), to: folder, sha256: mark)
    }
  }

  #if os(macOS)
    /// A ZIP file needs real checksums, and `ditto` to open it again.
    @Test func savesOneZipAndNothingElse() async throws {
      let zip = try await saveAccountCopy(from: OneAccount(hash: photoHash), named: "tupa-copy")
      let place = zip.deletingLastPathComponent()
      defer { try? FileManager.default.removeItem(at: place) }
      #expect(try FileManager.default.contentsOfDirectory(atPath: place.path) == ["tupa-copy.zip"])

      let ditto = try Process.run(
        URL(filePath: "/usr/bin/ditto"), arguments: ["-x", "-k", zip.path, folder.path])
      ditto.waitUntilExit()
      #expect(ditto.terminationStatus == 0)
      #expect(try read("tupa-copy/README.txt").hasPrefix("This is everything"))
      #expect(try read("tupa-copy/zones.json").contains(zone))
      #expect(try read("tupa-copy/zones/\(zone)/records.ndjson").contains("A/1"))
      #expect(try read("tupa-copy/zones/\(zone)/manifest.json").contains(photoHash))
      #expect(try read("tupa-copy/zones/\(zone)/assets/\(photoHash)") == "photo")
    }
  #endif
}
