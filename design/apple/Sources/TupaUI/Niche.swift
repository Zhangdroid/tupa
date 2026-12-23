#if os(iOS)
  import SwiftUI
  import TupaTokens

  /// A thing in a small opening in the wall. The light is on in the one that is chosen.
  public struct Niche: View {
    @Environment(\.colorScheme) private var scheme
    let icon: TupaIcon
    let lit: Bool
    let size: CGFloat
    /// `size` is the width of the opening, and the icon follows it.
    public init(_ icon: TupaIcon, lit: Bool = false, size: CGFloat = 54) {
      (self.icon, self.lit, self.size) = (icon, lit, size)
    }

    public var body: some View {
      let shape = UnevenRoundedRectangle(
        topLeadingRadius: size * 0.5, bottomLeadingRadius: size * 0.27,
        bottomTrailingRadius: size * 0.27, topTrailingRadius: size * 0.5)
      TupaIconView(icon, lit: lit)
        .frame(width: size * 0.66, height: size * 0.66)
        .foregroundStyle(lit ? glow.mix(with: .white, by: 0.5) : .muted.mix(with: .stone, by: 0.25))
        .frame(width: size, height: size * 1.05)
        .background {
          shape.fill(hollow)
          door.clipShape(shape).opacity(lit ? 1 : 0)
        }
        .animation(.easeOut(duration: 0.35), value: lit)
        .accessibilityHidden(true)
    }

    private var glow: Color { Color(TupaTokens.ColorValue.glow) }

    /// The wall above keeps the light out of the top.
    private var hollow: some ShapeStyle {
      let dark = scheme == .dark
      return LinearGradient(
        stops: [
          .init(color: dark ? .black.opacity(0.45) : .ink.opacity(0.15), location: 0),
          .init(color: dark ? .white.opacity(0.1) : .ink.opacity(0.05), location: 0.7),
        ], startPoint: UnitPoint(x: 0.7, y: 0), endPoint: UnitPoint(x: 0.3, y: 1)
      )
      .shadow(.inner(color: .black.opacity(dark ? 0.6 : 0.15), radius: 1, y: 1))
    }

    /// The door of the logo: green stone, and a light on its ground.
    private var door: some View {
      let light = Color.lit.mix(with: glow, by: 0.35)
      return ZStack {
        LinearGradient(
          colors: [.stone.mix(with: .black, by: scheme == .dark ? 0.62 : 0.55), .stone],
          startPoint: UnitPoint(x: 0.7, y: 0), endPoint: UnitPoint(x: 0.3, y: 1))
        RadialGradient(
          colors: [glow.opacity(0.2), glow.opacity(0)], center: UnitPoint(x: 0.5, y: 0.56),
          startRadius: 0, endRadius: size * 0.48)
        EllipticalGradient(
          stops: [
            .init(color: light, location: 0), .init(color: light.opacity(0.58), location: 0.45),
            .init(color: light.opacity(0), location: 1),
          ], center: .bottom, startRadiusFraction: 0, endRadiusFraction: 0.65)
      }
    }
  }
#endif
