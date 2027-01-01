import Foundation

/// The numbers of `packages/shared/scenes/src/wall/renderer.ts`. Keep the two alike.
struct WallPlan: Equatable, Sendable {
  /// An arched opening. `x` is its middle.
  struct Opening: Equatable, Sendable {
    var x: Double
    var bottom: Double
    var width: Double
    var height: Double
  }
  /// The wall without its crumbling rim. It always stands on its lower edge.
  var wall: CGRect
  /// How far the wall crumbles into the page.
  var rim: Double
  var openings: [Opening]
  /// Quiet courses of stone behind words.
  var bands: [ClosedRange<Double>]
  /// Whether a door hangs in the first opening.
  var hasDoor: Bool

  static let mostOpenings = 20
  static let mostBands = 8
}

/// Where each light stands. They are small windows in even rows, from the sill up, in the middle of
/// the opening. Few are large, many are fine, and each is one thing.
struct WallLights: Equatable, Sendable {
  /// The part of the opening that they may fill. The view above them stays free.
  static let room = 0.31
  var width = 0.0
  var height = 0.0
  var places: [CGPoint] = []

  init(in opening: WallPlan.Opening, count: Int) {
    guard count > 0 else { return }
    let inner = opening.width * 0.64
    let room = opening.height * Self.room
    let rise = 1.3
    var step = 7.5
    func inLine() -> Int { max(1, Int(inner / step)) }
    func rows(_ count: Int) -> Int { (count + inLine() - 1) / inLine() }
    while step > 1, Double(rows(count)) * step * rise > room { step *= 0.96 }
    // Past what the eye can tell apart the opening is simply full.
    let count = min(count, inLine() * max(1, Int(room / (step * rise))))
    // No line holds a single light at its end: the lines share them.
    let line = (count + rows(count) - 1) / rows(count)
    (width, height) = (step * 0.54, step * 0.8)
    places = (0..<count).map { at in
      let row = at / line
      let inRow = min(line, count - row * line)
      return CGPoint(
        x: opening.x + (Double(at % line) - Double(inRow - 1) / 2) * step,
        y: opening.bottom - max(2, step * 0.5) - Double(row) * step * rise)
    }
  }

  /// How much of each opening the step takes that holds the lights. It is the same everywhere on a
  /// wall, and no higher than the most lights need.
  static func step(in openings: [WallPlan.Opening], counts: [Int]) -> Double {
    zip(openings, counts).reduce(0) { most, one in
      let lights = WallLights(in: one.0, count: one.1)
      guard let last = lights.places.last else { return most }
      return max(most, (one.0.bottom - last.y + lights.height + 3) / one.0.height)
    }
  }
}
