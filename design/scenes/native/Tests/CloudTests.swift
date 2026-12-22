import CScenes
import Foundation
import Testing

@testable import TupaScenes

@Test func everySceneIsTheSameEachTime() {
  for scene in 0..<Int32(TUPA_SCENE_COUNT) {
    let count = 4096
    var clouds: [[Float]] = []
    for _ in 0..<2 {
      var (position, look) = ([Float](repeating: 0, count: count * 4), [Float](repeating: 0, count: count * 4))
      tupa_scene_cloud(scene, Int32(count), &position, &look)
      #expect(position.allSatisfy { $0.isFinite && abs($0) < 6 })
      clouds.append(position + look)
    }
    #expect(clouds[0] == clouds[1])
  }
}


/// The same cases as `design/scenes/src/field.test.ts`.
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
