import CScenes
import Testing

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
