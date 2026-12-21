import SwiftUI
import TupaTokens

extension Color {
  init(_ pair: TupaTokens.Pair) {
    #if os(iOS)
      self.init(
        uiColor: UIColor { traits in
          UIColor(Color(argb: traits.userInterfaceStyle == .dark ? pair.dark : pair.light))
        })
    #else
      self.init(argb: pair.light)
    #endif
  }
  private init(argb: UInt32) {
    func part(_ shift: UInt32) -> Double { Double((argb >> shift) & 0xFF) / 255 }
    self.init(.sRGB, red: part(16), green: part(8), blue: part(0), opacity: part(24))
  }
}

/// WenYuan Rounded when the app bundles it, otherwise the rounded system font.
func tupaFont(_ size: CGFloat, _ weight: Font.Weight = .regular, relativeTo style: Font.TextStyle)
  -> Font
{
  #if os(iOS)
    if UIFont(name: TupaTokens.fontFamily, size: size) != nil
      || UIFont.familyNames.contains(TupaTokens.fontFamily)
    {
      return .custom(TupaTokens.fontFamily, size: size, relativeTo: style).weight(weight)
    }
  #endif
  return .system(style, design: .rounded, weight: weight)
}

struct PrimaryButtonStyle: ButtonStyle {
  let busy: Bool
  @Environment(\.isEnabled) private var enabled
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  func makeBody(configuration: Configuration) -> some View {
    ZStack {
      configuration.label.opacity(busy ? 0 : 1)
      if busy { ProgressView().tint(Color(TupaTokens.ColorValue.onInk)) }
    }
    .font(tupaFont(17, .medium, relativeTo: .body))
    .foregroundStyle(Color(TupaTokens.ColorValue.onInk))
    .frame(maxWidth: .infinity, minHeight: TupaTokens.Size.control + 4)
    .background(Color(TupaTokens.ColorValue.ink), in: .capsule)
    .opacity(enabled || busy ? 1 : 0.35)
    .scaleEffect(configuration.isPressed && !reduceMotion ? 0.97 : 1)
    .animation(TupaTokens.Motion.lift, value: configuration.isPressed)
    .animation(TupaTokens.Motion.lead, value: enabled)
  }
}

struct FieldShape: ViewModifier {
  let focused: Bool
  func body(content: Content) -> some View {
    content
      .font(tupaFont(17, relativeTo: .body))
      .foregroundStyle(Color(TupaTokens.ColorValue.ink))
      .tint(Color(TupaTokens.ColorValue.ink))
      .padding(.horizontal, 20)
      .frame(minHeight: TupaTokens.Size.field)
      .background(Color(TupaTokens.ColorValue.recess), in: shape)
      .overlay {
        shape.strokeBorder(Color(TupaTokens.ColorValue.outline), lineWidth: 1.5)
          .opacity(focused ? 1 : 0)
      }
      .animation(TupaTokens.Motion.lead, value: focused)
  }
  private var shape: RoundedRectangle {
    .rect(cornerRadius: TupaTokens.Radius.field, style: .continuous)
  }
}
