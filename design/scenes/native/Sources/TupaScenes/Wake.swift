import Foundation

/// Grains part around a finger, and a moment later they find their way back.
struct Wake {
  private struct Point {
    var center: CGPoint
    var age = 0.0
    var force: Double
  }
  private var trail: [Point] = []
  private var finger: CGPoint?
  private var strength = 0.0
  private var at = CGPoint.zero

  var isBusy: Bool { !trail.isEmpty || (finger == nil && strength > 0.01) }

  mutating func move(to point: CGPoint) {
    if finger == nil, strength < 0.05 { at = point }
    finger = point
    if let last = trail.last?.center, hypot(last.x - point.x, last.y - point.y) <= 26 { return }
    add(point, force: 0.8)
  }
  mutating func press(_ point: CGPoint) { add(point, force: 1.6) }
  mutating func leave() { finger = nil }

  private mutating func add(_ point: CGPoint, force: Double) {
    trail.append(Point(center: point, force: force))
    if trail.count > 11 { trail.removeFirst() }
  }

  mutating func step(_ dt: Double, radius: Double) -> [Push] {
    for index in trail.indices { trail[index].age += dt }
    trail.removeAll { $0.age >= 2.6 }
    strength += ((finger == nil ? 0 : 0.75) - strength) * min(1, dt * 5)
    if let finger {
      at.x += (finger.x - at.x) * min(1, dt * 14)
      at.y += (finger.y - at.y) * min(1, dt * 14)
    }
    var pushes = trail.map { point in
      Push(
        center: point.center, radius: radius * (point.force > 1 ? 1.5 : 0.8),
        strength: point.force * min(1, point.age / 0.16) * exp(-max(0, point.age - 0.16) / 0.55))
    }
    if strength > 0.01 { pushes.append(Push(center: at, radius: radius, strength: strength)) }
    return pushes
  }
}
