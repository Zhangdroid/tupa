import Foundation
import Testing

@testable import TupaSpoken

private func says(_ language: Spoken, by lead: Double = 2) -> [Double] {
  Spoken.allCases.map { $0 == language ? 0 : -lead }
}
private func room(_ seconds: Double, loud: Float) -> [[Float]] {
  (0..<Int(seconds * 16)).map { _ in (0..<1000).map { loud * sin(Float($0) / 5) } }
}

@Test func prefersTheLanguagesOfThePersonWhenItIsClose() {
  #expect(decide([says(.ko, by: 1)], usual: [.zh, .en]).language == .zh)
  #expect(decide([says(.ko, by: 3)], usual: [.zh, .en]).language == .ko)
  #expect(decide([says(.zh, by: 1), says(.en, by: 4)], usual: []).language == .en)
  #expect(decide([says(.zh, by: 9)], usual: []).sure > 0.99)
}

@Test func listensToTheSpeechOnly() {
  var said = Said()
  var looks: [Int] = []
  for piece in room(2, loud: 0.006) { said.hear(piece) }
  #expect(said.start == nil && said.due() == nil && said.whole.isEmpty)
  for piece in room(7.5, loud: 0.2) {
    said.hear(piece)
    if let due = said.due() { looks.append(due.sound.count) }
  }
  #expect(looks == lengths)
  #expect(said.start == 30_400)
  #expect(said.whole.map(\.count) == [48_000, 48_000, 24_000])
}

@Test func hearsAQuietVoiceAndSkipsTheRustleBeforeIt() {
  var quiet = Said()
  for piece in room(1, loud: 0.0003) + room(1, loud: 0.004) { quiet.hear(piece) }
  #expect(quiet.start == 14_400)

  var rustle = Said()
  for piece in room(0.5, loud: 0.01) + room(1, loud: 0.0003) { rustle.hear(piece) }
  #expect(rustle.start == 0)
  for piece in room(1, loud: 0.2) { rustle.hear(piece) }
  #expect(rustle.start == 22_400)
}

#if canImport(CoreML)
  /// `TUPA_VOICES` is a folder with recordings such as `zh-1.wav`, 16 kHz.
  @Test(.enabled(if: ProcessInfo.processInfo.environment["TUPA_VOICES"] != nil))
  func knowsRealVoices() async throws {
    let folder = URL(filePath: ProcessInfo.processInfo.environment["TUPA_VOICES"]!)
    let files = try FileManager.default.contentsOfDirectory(
      at: folder, includingPropertiesForKeys: nil
    )
    .filter { $0.pathExtension == "wav" }
    var right = 0
    for file in files {
      let data = [UInt8](try Data(contentsOf: file)).dropFirst(44)
      let sound = stride(from: data.startIndex, to: data.endIndex - 1, by: 2).map {
        Float(Int16(bitPattern: UInt16(data[$0]) | UInt16(data[$0 + 1]) << 8)) / 32768
      }
      var said = Said()
      for at in stride(from: 0, to: sound.count - 1024, by: 1024) {
        said.hear(Array(sound[at..<at + 1024]))
      }
      let heard = await Ear.shared.decide(said.whole, usual: [.zh, .en])
      if heard?.language.rawValue == String(file.lastPathComponent.prefix(2)) { right += 1 }
    }
    print("right:", right, "of", files.count)
    #expect(Double(right) >= Double(files.count) * 0.95)
  }
#endif
