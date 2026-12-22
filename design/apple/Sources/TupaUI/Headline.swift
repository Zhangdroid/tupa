#if os(iOS)
  import SwiftUI
  import TupaTokens

  /// A headline whose main words, between asterisks, stand out from the rest. `design/language.md`
  /// says how to choose them.
  public struct Headline: View {
    let words: String
    let size: CGFloat
    public init(_ words: String, size: CGFloat = 42) { (self.words, self.size) = (words, size) }

    public var body: some View {
      let parts = words.split(separator: "*", omittingEmptySubsequences: false).map(String.init)
      // A name alone stands out as a whole.
      let plain = parts.count == 1
      parts.enumerated().reduce(Text(verbatim: "")) { line, part in
        let strong = plain || part.offset % 2 == 1
        return Text(
          "\(line)\(Text(verbatim: part.element).fontWeight(strong ? .heavy : .regular).foregroundStyle(.ink.opacity(strong ? 1 : 0.6)))"
        )
      }
      .font(tupaFont(size, relativeTo: .largeTitle)).tracking(size * -0.018)
      .lineHeight(.multiple(factor: 1.1))
      .accessibilityLabel(parts.joined())
      .accessibilityAddTraits(.isHeader)
    }
  }
#endif
