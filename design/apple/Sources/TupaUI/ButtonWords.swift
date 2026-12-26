#if os(iOS)
  import SwiftUI

  extension View {
    /// The words of a button stand on one line and get a little smaller before they are cut. Only the
    /// very large text sizes of accessibility may take a second line. Every button style of ours has
    /// this already, so it is for a button without a background.
    public func buttonWords() -> some View { modifier(ButtonWords()) }

    /// A small button of glass beside words. It takes the room it needs, and the words wrap.
    public func glassCapsule(prominent: Bool = false) -> some View {
      modifier(GlassCapsule(prominent: prominent))
    }
  }

  private struct ButtonWords: ViewModifier {
    @Environment(\.dynamicTypeSize) private var size
    func body(content: Content) -> some View {
      content
        .lineLimit(size.isAccessibilitySize ? 2 : 1).minimumScaleFactor(0.7)
        .multilineTextAlignment(.center)
    }
  }

  private struct GlassCapsule: ViewModifier {
    let prominent: Bool
    func body(content: Content) -> some View {
      Group {
        if prominent {
          content.buttonStyle(.glassProminent)
        } else {
          content.buttonStyle(.glass)
        }
      }
      .buttonBorderShape(.capsule).buttonWords().layoutPriority(1)
    }
  }
#endif
