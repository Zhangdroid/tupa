import Foundation

/// The numbers of `packages/shared/scenes/src/heap/shape.ts`. Keep the two alike.
struct HeapPlan: Equatable, Sendable {
  /// Where the opening of the arch is on the canvas.
  var x: Double
  var y: Double
  var width: Double
  var height: Double

  /// Grains for each square point. A large picture gets no more than a graphics chip draws with ease.
  var density: Double { min(1.5, 220_000 / (width * height)) }

  /// How far the stone reaches around the opening: the arch itself, and what crumbles into the page.
  static func reach(_ width: Double) -> (wall: Double, fade: Double) {
    (min(42, width * 0.12), min(28, width * 0.08))
  }
}

private struct Arch {
  var x: Double
  var bottom: Double
  var w: Double
  var h: Double
  private var spring: Double { bottom - h + w / 2 }

  func holds(_ x: Double, _ y: Double, more: Double = 0) -> Bool {
    let (r, dx) = (w / 2, abs(x - self.x))
    return dx < r + more && (y >= spring || hypot(dx, y - spring) < r + more)
  }
  func distance(_ x: Double, _ y: Double) -> Double {
    let (r, dx) = (w / 2, abs(x - self.x))
    return y < spring ? hypot(dx, y - spring) - r : max(0, dx - r)
  }
  /// A point on the edge, from the left foot (0) to the right foot (1), and which way it looks.
  func edge(_ s: Double, inward: Double = 0) -> (x: Double, y: Double, facing: Double) {
    let r = w / 2 - inward
    let (leg, half) = (h - w / 2, Double.pi * r)
    let d = s * (2 * leg + half)
    if d < leg { return (x - r, bottom - d, 1) }
    if d > leg + half { return (x + r, bottom - (2 * leg + half - d), -1) }
    let a = Double.pi - (d - leg) / r
    return (x + r * cos(a), bottom - leg - r * sin(a), -cos(a))
  }
}

private func lerp(_ a: Double, _ b: Double, _ t: Double) -> Double { a + (b - a) * t }
private func smooth(_ a: Double, _ b: Double, _ x: Double) -> Double {
  let t = min(1, max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
private func stone(_ u: Double, _ v: Double) -> Double {
  let (w, h) = (46.0, 22.0)
  let row = floor(v / h)
  let shift = abs(row).truncatingRemainder(dividingBy: 2) * 0.5
  let column = floor(u / w + shift)
  let (fu, fv) = ((u / w + shift - column) * w, v - row * h)
  let seam = min(fu, w - fu, fv, h - fv)
  let hash = sin(row * 127.1 + column * 311.7) * 43758.5
  return (hash - floor(hash) - 0.5) * 0.15 + (seam < 0.9 ? -0.17 : 0)
}

/// The grains of a stone arch and of the heap that can fill it.
struct Heap: Sendable {
  /// Numbers for one grain: its place and a random number, then its tone, size, the way it faces and
  /// how much light reaches it, then its rank.
  static let stride = 9
  /// How deep the arch is.
  private static let depth = 44.0
  private(set) var grains: [Float] = []
  /// How many grains fit into the arch.
  private(set) var inside = 0

  /// Every grain inside has a rank from 0 to 1, in the order in which a heap grows. Takes a while, so
  /// call it away from the main thread.
  init(_ plan: HeapPlan) {
    // Always the same numbers, so that a grain stays where it was when the page is opened again.
    var state = 11.0
    func random() -> Double {
      state = (state * 16807).truncatingRemainder(dividingBy: 2_147_483_647)
      return state / 2_147_483_647
    }
    let (w, h) = (plan.width, plan.height)
    let (middle, bottom) = (plan.x + w / 2, plan.y + h)
    let (wall, fade) = HeapPlan.reach(w)
    var grains: [Float] = []
    grains.reserveCapacity(Self.stride * 260_000)
    /// `rank` is below 0 for stone. `strength` says how much of the light reaches a grain.
    func put(
      _ x: Double, _ y: Double, _ z: Double, tone: Double, size: Double = 1, facing: Double = 0,
      strength: Double = 0, rank: Double = -1
    ) {
      let numbers = [x, y, z, random(), tone, size, facing, strength, rank]
      for number in numbers { grains.append(Float(number)) }
    }
    func cover(_ area: Double, _ density: Double, _ place: () -> Void) {
      for _ in 0..<Int((area * density * plan.density).rounded()) { place() }
    }
    let room = Arch(x: middle, bottom: bottom, w: w, h: h)
    let outer = Arch(x: middle, bottom: bottom, w: w + wall * 2, h: h + wall)

    // The wall crumbles into the page, so the picture has no frame.
    let reach = w / 2 + wall + fade
    cover(reach * 2 * (h + wall + fade), 1) {
      let x = middle + (random() * 2 - 1) * reach
      let y = bottom - random() * (h + wall + fade)
      if outer.holds(x, y) { return }
      let near = outer.distance(x, y)
      let keep = pow(1 - min(1, near / fade), 1.5)
      if random() > keep { return }
      let rim = 0.16 + (near < 1.5 ? 0.2 : 0) - (near > 13.6 ? 0.26 : 0)
      put(
        x, y, 0, tone: 0.44 + (near < 15 ? rim : stone(x - middle + 5000, bottom - y)),
        size: keep > 0.8 ? 1 : 0.54 + 0.2 * keep,
        strength: 0.1 * exp(-near / 26) * smooth(bottom - h * 0.8, bottom, y))
    }

    // The arch steps inward in four layers.
    let layers = 4
    for layer in 0..<layers {
      let i = Double(layer)
      let (cut, next) = (wall * i / 4, wall * (i + 1) / 4)
      let arch = Arch(x: middle, bottom: bottom, w: outer.w - cut * 2, h: outer.h - cut)
      let (front, back) = (-9 * i, layer == layers - 1 ? -Self.depth : -9 * (i + 1))
      let length = 2 * (arch.h - arch.w / 2) + Double.pi * arch.w / 2
      cover(length * (front - back), 1.2) {
        let k = random()
        let at = arch.edge(random())
        put(
          at.x, at.y, lerp(front, back, k), tone: 0.26 - 0.08 * k, facing: at.facing * 1.3,
          strength: (0.08 + 0.07 * i) * smooth(bottom - h, bottom, at.y))
      }
      cover(length * (next - cut), 1.1) {
        let k = random()
        let at = arch.edge(random(), inward: k * (next - cut))
        put(
          at.x, at.y, back,
          tone: 0.4 - i * 0.05 + (k > 0.86 ? 0.26 : 0) - (k < 0.12 ? 0.14 : 0),
          facing: at.facing * 0.4,
          strength: (0.06 + 0.06 * i) * smooth(bottom - h * 0.7, bottom, at.y))
      }
    }

    var places: [(x: Double, y: Double, height: Double)] = []
    cover(w * h, 1.35) {
      let x = middle + (random() - 0.5) * w
      let y = bottom - random() * h
      if !room.holds(x, y, more: 1) { return }
      let slope = hypot(x - middle, 26) * 0.44
      places.append((x, y, bottom - y + slope + sin(x * 0.045) * 2.2 + random() * 3))
    }
    let order = places.indices.sorted { places[$0].height < places[$1].height }
    // They stay in the mixed order of their places, so that every second one can be left out.
    var ranks = [Double](repeating: 0, count: places.count)
    for (rank, grain) in order.enumerated() {
      ranks[grain] = (Double(rank) + 0.5) / Double(places.count)
    }
    for (place, rank) in zip(places, ranks) {
      put(place.x, place.y, -Self.depth, tone: 0.1, size: 0.95, strength: 1, rank: rank)
    }
    (self.grains, inside) = (grains, places.count)
  }
}
