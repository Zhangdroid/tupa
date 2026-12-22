import Foundation

public enum CoverShape: String, Sendable {
  /// Keeps its lower third free for words.
  case tall
  /// Keeps its left half free for words.
  case wide
}

/// Where the still picture of a scene is, such as `arch`.
public func coverAddress(_ scene: String, _ shape: CoverShape) -> URL? {
  Bundle.module.url(forResource: "\(scene)-\(shape.rawValue)", withExtension: "webp")
}
