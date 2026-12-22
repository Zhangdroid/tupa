#if os(iOS)
  import SwiftUI
  import TupaTokens

  /// An icon that says what its button does.
  public struct IconLabel: View {
    let title: String
    let icon: TupaIcon
    let size: CGFloat
    let angle: Angle
    public init(_ title: String, _ icon: TupaIcon, size: CGFloat = 20, angle: Angle = .zero) {
      self.title = title
      self.icon = icon
      self.size = size
      self.angle = angle
    }
    /// The arrow that leads back.
    public static func back(_ title: String) -> IconLabel {
      IconLabel(title, .down, size: 28, angle: .degrees(90))
    }
    public var body: some View {
      TupaIconView(icon).frame(width: size, height: size).rotationEffect(angle)
        .accessibilityElement(children: .ignore).accessibilityLabel(title)
    }
  }

  /// A row of a system menu, which takes only pictures and no views.
  public struct MenuLabel: View {
    let title: String
    let icon: TupaIcon
    let scheme: ColorScheme
    public init(_ title: String, _ icon: TupaIcon, _ scheme: ColorScheme) {
      self.title = title
      self.icon = icon
      self.scheme = scheme
    }
    public var body: some View {
      Label {
        Text(title)
      } icon: {
        if let picture = Self.picture(icon, scheme) {
          Image(uiImage: picture).renderingMode(.original)
        }
      }
    }

    private struct Key: Hashable {
      let icon: TupaIcon
      let dark: Bool
    }
    @MainActor private static var known: [Key: UIImage] = [:]
    @MainActor private static func picture(_ icon: TupaIcon, _ scheme: ColorScheme) -> UIImage? {
      let key = Key(icon: icon, dark: scheme == .dark)
      if let picture = known[key] { return picture }
      let renderer = ImageRenderer(
        content: TupaIconView(icon).frame(width: 24, height: 24).foregroundStyle(.ink)
          .environment(\.colorScheme, scheme))
      renderer.scale = 3
      known[key] = renderer.uiImage
      return known[key]
    }
  }
#endif
