import Foundation

/// The languages of Tupa, in the order in which the model gives its scores.
public enum Spoken: String, CaseIterable, Sendable {
  case zh, en, ja, ko, fr, de, es
}

public let spokenRate = 16_000
/// The model listens to one of these lengths, in samples.
let lengths = [16_000, 24_000, 32_000, 48_000]

public struct Decision: Equatable, Sendable {
  public let language: Spoken
  /// From 0 to 1.
  public let sure: Double
}

/// Each entry of `scores` holds the logarithms of the chances for one stretch of speech.
public func decide(_ scores: [[Double]], usual: Set<Spoken>) -> Decision {
  // Someone rarely speaks a language that they set up nowhere.
  let total = Spoken.allCases.enumerated().map { index, language in
    scores.reduce(0) { $0 + $1[index] } + (usual.contains(language) ? log(4) : 0)
  }
  let top = total.max()!
  let all = total.reduce(0) { $0 + exp($1 - top) }
  return Decision(language: Spoken.allCases[total.firstIndex(of: top)!], sure: 1 / all)
}

/// Keeps what someone says and finds the first words, so that silence before them does not count.
public struct Said: Sendable {
  public private(set) var sound: [Float] = []
  /// In samples from the beginning.
  public private(set) var start: Int?
  /// Where the last loud part ended.
  public private(set) var end = 0
  private var quiet = Float.infinity
  private var next = 0

  public init() {}

  /// A piece of 10 to 100 ms.
  public mutating func hear(_ piece: [Float]) {
    let power = piece.reduce(0) { $0 + $1 * $1 } / Float(max(1, piece.count))
    // Digital silence says nothing about the room.
    if power > 1e-9 { quiet = min(quiet, power) }
    if power > max(2.5e-5, min(quiet, 1e-3) * 4) {
      if start == nil { start = max(0, sound.count - spokenRate / 10) }
      end = sound.count + piece.count
    }
    sound += piece
  }

  /// A stretch that is long enough for a new look, at 1, 1.5, 2 and 3 seconds of speech, and how
  /// sure an answer has to be.
  public mutating func due() -> (sound: [Float], least: Double)? {
    guard let start, let ready = lengths.lastIndex(where: { $0 <= end - start }), ready >= next
    else { return nil }
    next = ready + 1
    return (cut(start, lengths[ready]), ready < 2 ? 0.6 : 0)
  }

  /// All that was said, in stretches for the model. Empty if nobody spoke.
  public var whole: [[Float]] {
    guard let start else { return [] }
    var parts: [[Float]] = []
    for at in stride(from: start, to: end, by: lengths.last!) where parts.count < 5 {
      if let length = lengths.last(where: { $0 <= end - at }) {
        parts.append(cut(at, length))
      } else if parts.isEmpty {
        // A single word is filled up with silence.
        parts.append(cut(at, lengths[0]))
      }
    }
    return parts
  }

  private func cut(_ from: Int, _ length: Int) -> [Float] {
    let part = Array(sound[from..<min(sound.count, from + length)])
    return part + Array(repeating: 0, count: length - part.count)
  }
}
