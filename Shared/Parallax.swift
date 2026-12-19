import CoreGraphics
import Foundation

/// Integrate device-local rates, keeping the reference within one travel limit
/// of the current pose. Reversing direction always moves the illustration.
struct Parallax {
  private var last: TimeInterval?
  private var target = CGPoint.zero
  private(set) var point = CGPoint.zero

  mutating func update(time: TimeInterval, pitch: Double, yaw: Double, roll: Double) {
    defer { last = time }
    guard let last else { return }
    let dt = time - last
    guard dt > 0, dt < 0.2 else { return }
    func advance(_ value: Double, _ rate: Double) -> Double {
      let motion = abs(rate) < 0.009 ? 0 : rate
      return min(1, max(-1, value + motion * dt / 0.28))
    }
    target.x = advance(target.x, yaw - 0.7 * roll)
    target.y = advance(target.y, pitch)
    let blend = 1 - exp(-dt / 0.065)
    point.x += (target.x - point.x) * blend
    point.y += (target.y - point.y) * blend
  }
}
