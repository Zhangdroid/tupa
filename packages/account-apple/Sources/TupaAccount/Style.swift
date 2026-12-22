import SwiftUI
import TupaTokens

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
