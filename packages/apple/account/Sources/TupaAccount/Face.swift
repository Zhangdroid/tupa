import Foundation

/// What stands for a person who has no photo. `packages/web/account/src/faces.ts` has the same list for
/// the web, so everyone looks the same everywhere.
public enum PersonFace {
  enum Tint { case sky, leaf, warm, lilac }

  public static let all = ["🐧", "🌿", "😊", "🐱", "🦊", "🐻", "🌸", "☀️", "🐨", "🦋", "🌈", "🐸"]

  static func tint(_ face: String) -> Tint {
    switch face {
    case "🌿", "🐨", "🐸": .leaf
    case "🐱", "🦊", "🐻", "☀️", "😊": .warm
    case "🌸", "🦋", "🌈": .lilac
    default: .sky
    }
  }

  /// For someone who has not chosen yet.
  static func first(for id: String) -> String {
    all[id.unicodeScalars.reduce(0) { $0 + Int($1.value) } % all.count]
  }
}
