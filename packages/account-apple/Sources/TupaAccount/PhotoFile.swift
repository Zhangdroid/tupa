import Foundation

/// The last photo of the person, so that it shows without a network. Its name is its id.
struct PhotoFile: Sendable {
  let folder: URL
  init(folder: URL) { self.folder = folder.appending(path: "tupa-photo", directoryHint: .isDirectory) }

  func read(_ id: String?) -> Data? {
    guard let id, Self.isSafe(id) else { return nil }
    return try? Data(contentsOf: folder.appending(path: id))
  }

  func write(_ data: Data, _ id: String) {
    guard Self.isSafe(id) else { return }
    // Without room on the device, the photo is fetched again next time.
    try? FileManager.default.removeItem(at: folder)
    try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    try? data.write(to: folder.appending(path: id), options: .atomic)
  }

  func erase() { try? FileManager.default.removeItem(at: folder) }

  private static func isSafe(_ id: String) -> Bool {
    !id.isEmpty && id.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber) }
  }
}

/// One sign-in of the person.
public struct AccountDevice: Decodable, Equatable, Identifiable, Sendable {
  public let id: String
  public let label: String?
  public let current: Bool
  /// In milliseconds.
  let createdAt: Double
  public var since: Date { Date(timeIntervalSince1970: createdAt / 1000) }
}
