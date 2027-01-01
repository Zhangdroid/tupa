import Foundation

extension Messages {
  /// The smallest part of a sentence that stays together on a line. A screen that shows something
  /// living inside a sentence lays out these, because one text cannot hold a moving view.
  public struct Word: Hashable, Sendable {
    public let text: String
    /// The tag that it stands in, or that shows something in its place when `text` is empty.
    public let tag: String?
    /// A space follows, unless the line ends here.
    public internal(set) var space = false
    /// A line may end after it.
    public internal(set) var breaks = false
  }

  public static func words(_ pieces: [Piece]) -> [Word] {
    var words: [Word] = []
    func close(space: Bool) {
      guard let last = words.indices.last else { return }
      words[last].space = words[last].space || space
      words[last].breaks = words[last].breaks || space
    }
    for piece in pieces {
      let (text, tag): (String, String?) =
        switch piece {
        case .text(let text): (text, nil)
        case .tag(let name, let text): (text, name)
        }
      if text.isEmpty {
        words.append(Word(text: "", tag: tag))
        continue
      }
      var run = ""
      func end() {
        if !run.isEmpty { words.append(Word(text: run, tag: tag)) }
        run = ""
      }
      for character in text {
        if character == " " || character == "\n" {
          end()
          close(space: true)
        } else if character.standsAlone, run.last != "\u{a0}" {
          // After a no-break space it stays with what stands before, such as a number.
          end()
          // Chinese and Japanese have no spaces. A line can end anywhere but before a mark.
          if let last = words.indices.last, !words[last].space { words[last].breaks = true }
          words.append(Word(text: String(character), tag: tag))
        } else if character.isWideMark {
          end()
          words.append(Word(text: String(character), tag: tag))
          words[words.count - 1].breaks = !"（《「『【".contains(character)
        } else {
          run.append(character)
        }
      }
      end()
    }
    return words
  }
}

extension Character {
  /// A Chinese character or a full kana. Korean has spaces, so its words stay whole.
  fileprivate var standsAlone: Bool {
    !isWideMark
      && unicodeScalars.contains {
        (0x3400...0x9FFF).contains($0.value) || (0x3041...0x30FF).contains($0.value)
      }
  }
  /// A mark that is as wide as a Chinese character, such as `，`. A line does not begin with it, and
  /// not with a small kana either.
  fileprivate var isWideMark: Bool {
    if "ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶー・".contains(self) { return true }
    return unicodeScalars.contains {
      (0x3001...0x303F).contains($0.value) || (0xFF01...0xFF20).contains($0.value)
    }
  }
}
