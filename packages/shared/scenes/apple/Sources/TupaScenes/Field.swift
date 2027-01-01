import Foundation

#if canImport(Metal)
  import Metal
#endif

/// A coarse grid of springs over the page, as in `packages/shared/scenes/src/field.ts`. A finger pushes the
/// cells near it, and every grain follows the cell it is in.
struct Field {
  /// A phone is tall, so there are more rows than on the web.
  static let columns = 40
  static let rows = 84

  /// The shift of every cell in points.
  private(set) var shift = [SIMD2<Float>](repeating: .zero, count: columns * rows)
  private var speed = [SIMD2<Float>](repeating: .zero, count: columns * rows)
  private var finger: SIMD2<Float>?
  private var travel = SIMD2<Float>.zero
  private var burst: Float = 0
  /// About the largest shift.
  private(set) var reach: Float = 1
  /// False once every cell is back in its place.
  private(set) var isBusy = false

  mutating func move(to point: CGPoint, pressed: Bool = false) {
    let next = SIMD2(Float(point.x), Float(point.y))
    if let finger { travel += next - finger }
    finger = next
    if pressed { burst = 1 }
    isBusy = true
  }
  mutating func leave() {
    finger = nil
    travel = .zero
  }

  private static func length(_ v: SIMD2<Float>) -> Float { (v * v).sum().squareRoot() }

  mutating func step(_ dt: Double, page: CGSize, radius: Float) {
    guard isBusy, page.width > 0, page.height > 0 else { return }
    reach = radius * 0.3
    let cell = SIMD2(Float(page.width) / Float(Self.columns), Float(page.height) / Float(Self.rows))
    // Small steps keep the springs steady when a frame is late.
    let steps = Int((dt / 0.017).rounded(.up))
    let h = Float(dt) / Float(steps)
    let damping = exp(-7 * h)
    // The grains are swept along a little, but a fast finger does not tear the picture.
    let pace = Self.length(travel)
    let sweep = pace > 0 ? min(pace, radius) / pace * 1.6 : 0
    let rest = finger == nil ? 0 : 0.55 + burst * 1.4
    var largest: Float = 0
    for row in 0..<Self.rows {
      for column in 0..<Self.columns {
        let index = row * Self.columns + column
        var target = SIMD2<Float>.zero
        if let finger {
          let d = SIMD2(Float(column) + 0.5, Float(row) + 0.5) * cell - finger
          let near = (d * d).sum() / (radius * radius)
          if near < 5 {
            let force = exp(-near * 1.3)
            target = d * (rest * reach * force / (Self.length(d) + 4))
            speed[index] += travel * (sweep * force)
          }
        }
        for _ in 0..<steps {
          speed[index] = (speed[index] + (target - shift[index]) * (46 * h)) * damping
          shift[index] += speed[index] * h
        }
        largest = max(largest, abs(shift[index].x), abs(shift[index].y))
      }
    }
    travel = .zero
    burst *= Float(exp(-dt * 9))
    if finger == nil, largest < 0.2 { self = Field() }
  }

  #if canImport(Metal)
    func buffer(_ device: any MTLDevice) -> (any MTLBuffer)? {
      shift.withUnsafeBytes { device.makeBuffer(bytes: $0.baseAddress!, length: $0.count) }
    }
  #endif
}
