import Foundation
import Testing

@testable import TupaProblems

struct ProblemsTests {
  /// As Apple shows it for `MXCallStackTree`, with a second thread that has nothing to do with it.
  static let tree = Data(
    #"""
    {"callStackPerThread":true,"callStacks":[
      {"threadAttributed":false,"callStackRootFrames":[{"binaryName":"libsystem_kernel.dylib","offsetIntoBinaryTextSegment":1}]},
      {"threadAttributed":true,"callStackRootFrames":[{"binaryUUID":"AAAA","binaryName":"libswiftCore.dylib","offsetIntoBinaryTextSegment":255,"address":74565,"sampleCount":1,
        "subFrames":[{"binaryUUID":"70B89F27-1634-3580-A695-57CDB41D7743","binaryName":"Trip","offsetIntoBinaryTextSegment":1715004,"address":7}]}]}
    ]}
    """#.utf8)

  static func report(_ frames: String = "Trip") -> ProblemReport {
    ProblemReport(
      app: "trip", version: "2.0.2 (24)", system: "iOS 26.2", kind: .crash,
      name: nameOf(signal: 11),
      stack: CallStack(json: tree, binary: frames), at: Date(timeIntervalSince1970: 1_798_000_000))
  }

  static func box(_ now: @escaping @Sendable () -> Date = { Date() }) -> ProblemBox {
    ProblemBox(
      FileManager.default.temporaryDirectory.appending(path: "\(UUID())/problems.json"), now: now)
  }

  actor Post {
    var letters: [[String: Any]] = []
    let answer: Bool
    init(_ answer: Bool) { self.answer = answer }
    func take(_ data: Data) -> Bool {
      letters.append((try? JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:])
      return answer
    }
    var counts: [[Int]] {
      letters.map { ($0["items"] as? [[String: Any]] ?? []).compactMap { $0["count"] as? Int } }
    }
    var first: [String: Any]? { (letters.first?["items"] as? [[String: Any]])?.first }
    var names: [String] { first.map { $0.keys.sorted() } ?? [] }
    var saysNoMessage: Bool { first?["message"] is NSNull }
  }

  @Test func readsTheThreadThatBroke() {
    let stack = CallStack(json: Self.tree, binary: "Trip")
    #expect(stack.frames == ["libswiftCore.dylib+0xff", "Trip+0x1a2b3c"])
    #expect(stack.build == "70B89F27-1634-3580-A695-57CDB41D7743")
    #expect(CallStack(json: Data("nonsense".utf8), binary: "Trip").frames == [])
  }

  @Test func sendsWhatTheServerExpects() async {
    let (box, post) = (Self.box(), Post(true))
    await box.keep(Self.report())
    await box.keep(Self.report())
    await box.send { await post.take($0) }
    #expect(await post.counts == [[2]])
    #expect(
      await post.names == [
        "app", "at", "build", "count", "frames", "kind", "message", "name", "platform", "system",
        "version",
      ])
    #expect(await post.saysNoMessage)
    // There is nothing left.
    await box.send { await post.take($0) }
    #expect(await post.counts.count == 1)
  }

  @Test func waitsAnHourWhenTheServerIsAway() async {
    final class Clock: @unchecked Sendable { var now = Date(timeIntervalSince1970: 1_798_000_000) }
    let clock = Clock()
    let (box, post) = (Self.box { clock.now }, Post(false))
    await box.keep(Self.report())
    await box.send { await post.take($0) }
    clock.now += 3000
    await box.send { await post.take($0) }
    #expect(await post.counts == [[1]])
    clock.now += 700
    await box.send { await post.take($0) }
    #expect(await post.counts == [[1], [1]])
  }
}
