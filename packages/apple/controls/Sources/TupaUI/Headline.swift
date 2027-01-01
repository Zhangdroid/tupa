#if os(iOS)
  import SwiftUI
  import TupaTokens

  /// A headline whose main words, between asterisks, stand out from the rest. `packages/shared/design/language.md`
  /// says how to choose them.
  public struct Headline: View {
    let words: String
    let size: CGFloat
    public init(_ words: String, size: CGFloat = 42) { (self.words, self.size) = (words, size) }

    private static func meet(_ before: Character?, _ after: Character?) -> Bool {
      func isWide(_ one: Character) -> Bool {
        one.unicodeScalars.contains { (0x3041...0x9FFF).contains($0.value) }
      }
      func isLatin(_ one: Character) -> Bool { one.isASCII && (one.isLetter || one.isNumber) }
      guard let before, let after else { return false }
      return isWide(before) && isLatin(after) || isLatin(before) && isWide(after)
    }

    public var body: some View {
      let parts = words.split(separator: "*", omittingEmptySubsequences: false).map(String.init)
      // A name alone stands out as a whole.
      let plain = parts.count == 1
      parts.enumerated().reduce(Text(verbatim: "")) { line, part in
        let strong = plain || part.offset % 2 == 1
        // Latin letters stand a little apart from Chinese words.
        let gap = part.offset > 0 && Self.meet(parts[part.offset - 1].last, part.element.first)
        return Text(
          "\(line)\(Text(verbatim: (gap ? "\u{2009}" : "") + part.element).fontWeight(strong ? .heavy : .regular).foregroundStyle(.ink.opacity(strong ? 1 : 0.6)))"
        )
      }
      .font(tupaFont(size, relativeTo: .largeTitle)).tracking(size * -0.018)
      .lineHeight(.multiple(factor: 1.1))
      .accessibilityLabel(parts.joined().replacing("\n", with: " "))
      .accessibilityAddTraits(.isHeader)
    }
  }
#endif
