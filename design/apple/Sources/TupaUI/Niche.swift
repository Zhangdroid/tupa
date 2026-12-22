#if os(iOS)
  import SwiftUI
  import TupaTokens

  /// A thing in a small opening in the wall. The light is on in the one that is chosen.
  public struct Niche: View {
    let icon: TupaIcon
    let lit: Bool
    public init(_ icon: TupaIcon, lit: Bool = false) { (self.icon, self.lit) = (icon, lit) }

    public var body: some View {
      let shape = UnevenRoundedRectangle(
        topLeadingRadius: 27, bottomLeadingRadius: 9, bottomTrailingRadius: 9,
        topTrailingRadius: 27,
        style: .continuous)
      TupaIconView(icon, lit: lit, light: TupaTokens.ColorValue.glow)
        .frame(width: 32, height: 32)
        .foregroundStyle(lit ? Color(TupaTokens.ColorValue.onLit) : .muted)
        .padding(.bottom, 9)
        .frame(width: 54, height: 60, alignment: .bottom)
        .background {
          shape.fill(.field)
          shape.fill(light).opacity(lit ? 1 : 0)
        }
        .animation(.easeOut(duration: 0.35), value: lit)
        .accessibilityHidden(true)
    }

    /// It comes from below, as from a lamp on the ground.
    private var light: EllipticalGradient {
      let (glow, lit) = (Color(TupaTokens.ColorValue.glow), Color.lit)
      return EllipticalGradient(
        stops: [
          .init(color: glow, location: 0),
          .init(color: lit.mix(with: glow, by: 0.4), location: 0.58),
          .init(color: lit, location: 1),
        ], center: .bottom, startRadiusFraction: 0, endRadiusFraction: 0.9)
    }
  }
#endif
