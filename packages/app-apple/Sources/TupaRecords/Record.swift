import Foundation
import Synchronization

/// One record, as the server sends it.
public struct Record: Codable, Hashable, Sendable, Identifiable {
  public var id: String
  public var zoneId: String
  public var type: String
  public var source: String?
  public var schemaVersion = 1
  public var createdAt: String
  public var updatedAt: String
  public var updatedBy: String
  /// When each field last changed, so two devices can edit different fields of one record.
  public var clocks: [String: String] = [:]
  public var deleted = false
  public var payload: Payload
}

/// Something a screen asks to be saved.
public enum Write: Sendable {
  /// Give an `id` from `uuid7()` when other records in the same write refer to this one.
  case create(type: String, Payload, id: String? = nil)
  case update(id: String, Payload, unset: [String] = [])
  case remove(id: String)
  case restore(id: String)
}

public struct NewRecord: Sendable {
  public let type: String
  public let payload: Payload
  public let id: String?
  public init(type: String, payload: Payload, id: String? = nil) {
    self.type = type
    self.payload = payload
    self.id = id
  }
}

private let lastID = Mutex((time: Int64(0), counter: UInt16(0)))

/// A UUIDv7. Ids made by one app sort in the order they were made, also within a millisecond.
public func uuid7() -> String {
  var bytes = UUID().uuid
  let (time, counter) = lastID.withLock { last in
    let now = Int64(Date().timeIntervalSince1970 * 1000)
    if now > last.time {
      // Starting in the lower half leaves room to count up.
      last = (now, UInt16(bytes.6 & 7) << 8 | UInt16(bytes.7))
    } else if last.counter == 0xFFF {
      last = (last.time + 1, 0)
    } else {
      last.counter += 1
    }
    return last
  }
  withUnsafeMutableBytes(of: &bytes) { bytes in
    for i in 0..<6 { bytes[i] = UInt8(truncatingIfNeeded: time >> ((5 - i) * 8)) }
  }
  bytes.6 = 0x70 | UInt8(counter >> 8)
  bytes.7 = UInt8(counter & 0xFF)
  bytes.8 = 0x80 | (bytes.8 & 0x3F)
  return UUID(uuid: bytes).uuidString.lowercased()
}
