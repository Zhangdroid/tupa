import Foundation
import TupaRecords

/// Why a request had no answer that can be used. `code` is the word of the server.
public enum DataFailure: Error, Equatable, Sendable {
  case offline, signedOut, invalid
  case refused(status: Int, code: String)
}

/// The calls for files on the server. `send` works as the signed-in person, and `path` starts after `/v1/`.
public struct DataServer: Sendable {
  public typealias Send =
    @Sendable (
      _ path: String, _ method: String, _ zone: String?, _ body: Data?
    ) async throws -> Data
  public let send: Send
  public init(send: @escaping Send) { self.send = send }

  public func file(_ hash: String, zone: String) async throws -> Data {
    let data = try await send("assets/" + hash, "GET", zone, nil)
    guard sha256(data) == hash else { throw DataFailure.invalid }
    return data
  }
  public func thumbnail(_ hash: String, zone: String) async throws -> Data {
    try await send("assets/\(hash)/thumbnail", "GET", zone, nil)
  }
  public func keep(thumbnail: Data, of hash: String, zone: String) async throws {
    _ = try await send("assets/\(hash)/thumbnail", "PUT", zone, thumbnail)
  }
}

extension DataServer {
  public func uploadLimit() async throws -> Int {
    let data = try await send("assets/capabilities", "GET", nil, nil)
    let answer = try? JSONDecoder().decode(JSON.self, from: data)
    guard let limit = answer?["directMaxBytes"]?.int else { throw DataFailure.invalid }
    return limit
  }
  /// The record of the same file, whatever kind it was given, also a deleted one.
  public func find(source: String, type: FileType? = nil, zone: String) async throws -> Record? {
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
  public func upload(_ data: Data, as hash: String, zone: String) async throws {
    _ = try await send("assets/" + hash, "PUT", zone, data)
  }
  public func create(_ operation: Payload, zone: String) async throws {
    let body = try JSONEncoder().encode(["operations": [JSON.object(operation)]])
    _ = try await send("sync", "POST", zone, body)
  }
}
