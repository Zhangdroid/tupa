import CScenes
import Foundation
import Testing

@testable import TupaScenes

@Test func everySceneIsTheSameEachTime() {
  for scene in 0..<Int32(TUPA_SCENE_COUNT) {
    let count = 4096
    var clouds: [[Float]] = []
    for _ in 0..<2 {
      var (position, look) = (
        [Float](repeating: 0, count: count * 4), [Float](repeating: 0, count: count * 4)
      )
      tupa_scene_cloud(scene, Int32(count), &position, &look)
      #expect(position.allSatisfy { $0.isFinite && abs($0) < 6 })
      clouds.append(position + look)
    }
    #expect(clouds[0] == clouds[1])
  }
}

/// The same cases as `packages/shared/scenes/src/field.test.ts`.
@Test func grainsPartGentlyAndReturn() {
  var field = Field()
  let page = CGSize(width: 400, height: 840)
  func largest() -> Float { field.shift.map { max(abs($0.x), abs($0.y)) }.max()! }
  field.move(to: CGPoint(x: 200, y: 420))
  for _ in 0..<60 { field.step(1 / 60, page: page, radius: 60) }
  #expect(field.shift[42 * Field.columns + 23].x > 1)
  #expect(field.shift[42 * Field.columns + 16].x < -1)
  #expect(field.shift[5 * Field.columns + 5] == .zero)
  for frame in 0..<240 {
    let angle = Double(frame) / 60 * 14
    field.move(to: CGPoint(x: 200 + 90 * cos(angle), y: 420 + 90 * sin(angle)))
    field.step(frame % 9 == 0 ? 0.1 : 1 / 60, page: page, radius: 60)
  }
  #expect(largest() < 45)
  field.leave()
  for _ in 0..<180 { field.step(1 / 60, page: page, radius: 60) }
  #expect(!field.isBusy && largest() == 0)
}

/// The same numbers as `packages/shared/scenes/src/heap/shape.ts`.
@Test func aHeapFillsItsArchFromTheGround() {
  let plan = HeapPlan(x: 90, y: 90, width: 212, height: 262)
  let heap = Heap(plan)
  let grains = stride(from: 0, to: heap.grains.count, by: Heap.stride).map {
    Array(heap.grains[$0..<$0 + Heap.stride])
  }
  let inside = grains.filter { $0[8] >= 0 }
  #expect(inside.count == heap.inside && heap.inside > 80_000)
  #expect(grains.allSatisfy { $0[1] <= 352.001 && $0.allSatisfy(\.isFinite) })
  func height(_ grains: [[Float]]) -> Float {
    grains.reduce(0) { $0 + 352 - $1[1] } / Float(grains.count)
  }
  #expect(height(inside.filter { $0[8] < 0.1 }) < 20)
  #expect(height(inside.filter { $0[8] > 0.9 }) > 180)
}

@Test func everyThingIsOneLightInItsWindow() {
  let opening = WallPlan.Opening(x: 50, bottom: 200, width: 60, height: 90)
  for count in [0, 1, 5, 12, 180] {
    let lights = WallLights(in: opening, count: count)
    #expect(lights.places.count == count)
    #expect(lights.places.allSatisfy { abs($0.x - 50) < 24 && $0.y <= 198 && $0.y > 168 })
  }
  let many = WallLights(in: opening, count: 90_000).places
  #expect(many.count > 500 && many.allSatisfy { $0.y > 168 })
  // In even rows, in the middle of the window.
  let five = WallLights(in: opening, count: 5).places
  #expect(five.map(\.x).reduce(0, +) == 250 && Set(five.map(\.y)).count == 1)
}

@Test func theStepIsNoHigherThanTheMostLightsNeed() {
  let opening = WallPlan.Opening(x: 40, bottom: 200, width: 46, height: 110)
  let few = WallLights.step(in: [opening, opening], counts: [2, 0])
  let many = WallLights.step(in: [opening, opening], counts: [2, 90_000])
  #expect(WallLights.step(in: [opening], counts: [0]) == 0)
  #expect(few > 0 && few < many && many < 0.36)
}
