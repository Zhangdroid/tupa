import Foundation
import TupaRecords

/// How the server is doing, for its administrator. See `docs/operate/server-status.md`.
public struct ServerStatus: Codable, Hashable, Sendable {
  /// What needs the administrator, the most urgent first. The names are those of the texts.
  public enum Issue: String, Sendable {
    case filesUnavailable = "files_unavailable"
    case diskLow = "disk_low"
    case accountLow = "account_low"
    case recordsLow = "records_low"
  }
  public struct Records: Codable, Hashable, Sendable {
    public var name: String?
    public var bytes: Int?
    /// What the free plan of the host covers. Nothing where there is no such plan.
    public var included: Int?
  }
  public struct Files: Codable, Hashable, Sendable {
    public var name: String?
    /// The files of everyone.
    public var bytes: Int
    public var included: Int?
  }
  public struct Disk: Codable, Hashable, Sendable {
    public var free: Int
    public var total: Int
  }
  public struct Account: Codable, Hashable, Sendable {
    public var used: Int
    public var quota: Int
  }
  public struct Service: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var name: String?
    public var on: Bool
  }
  public var place: String
  var issues: [String]
  public var records: Records
  public var files: Files
  public var disk: Disk?
  public var account: Account
  /// In the order of the server.
  public var services: [Service]

  /// A newer server may know more of them than this app has words for.
  public var problems: [Issue] { issues.compactMap(Issue.init) }

  /// What still fits: the account may allow more than the disk has, or the other way round.
  public var room: Int { max(0, min(account.quota - account.used, disk?.free ?? .max)) }
  /// How much of everything that could be kept is there, from 0 to 1.
  public func share(adding bytes: Int = 0) -> Double {
    let total = account.used + room
    return total > 0 ? min(1, Double(account.used + bytes) / Double(total)) : 1
  }

  public enum Cost: String, Sendable { case gratis, own, aws }
  /// What can be said for sure about the price of keeping things. Nothing where it is unknown.
  public var cost: Cost? {
    if place == "aws" { return .aws }
    if let included = files.included {
      // All that still fits has to be covered too.
      let covered = files.bytes + room <= included
      return covered && (records.bytes ?? 0) <= records.included ?? .max ? .gratis : nil
    }
    return disk == nil ? nil : .own
  }
}

/// Steps of 1, 2 or 5 times a power of ten, so that a slider up to `most` has at most 200.
public func step(for most: Int) -> Int {
  let least = max(1, Double(most) / 200)
  let ten = pow(10, floor(log10(least)))
  return Int(ten * ([1, 2, 5].first { ten * $0 >= least } ?? 10))
}

extension DataServer {
  /// Only the administrator gets an answer.
  public func status() async throws -> ServerStatus {
    let data = try await send("me/server", "GET", nil, nil)
    do { return try JSONDecoder().decode(ServerStatus.self, from: data) } catch {
      throw DataFailure.invalid
    }
  }
}

/// Only checked fields can reach a copied report. No server addresses or account data.
public struct RecoveryStatus: Codable, Hashable, Sendable {
  public struct Job: Codable, Hashable, Sendable {
    public let state: String
    public let success: Double?
  }
  public let backup: Job
  public let drill: Job
}

public struct StorageCheck: Codable, Hashable, Sendable {
  public struct Service: Codable, Hashable, Sendable {
    public let id: String
    public let state: String
  }
  public let checkedAt: Double
  public let database: Bool
  public let storage: Bool
  public let sampled: Int
  public let failed: Int
  public let services: [Service]

  public func text(jobs: RecoveryStatus?) -> String {
    struct Report: Encodable {
      let jobs: RecoveryStatus?
      let report: StorageCheck
    }
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
    guard let bytes = try? encoder.encode(Report(jobs: jobs, report: self)) else { return "" }
    return String(decoding: bytes, as: UTF8.self)
  }
}
