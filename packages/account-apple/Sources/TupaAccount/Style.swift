import SwiftUI
import TupaTokens

struct PrimaryButtonStyle: ButtonStyle {
  let busy: Bool
  @Environment(\.isEnabled) private var enabled
  @Environment(\.dynamicTypeSize) private var typeSize
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  func makeBody(configuration: Configuration) -> some View {
    ZStack {
      configuration.label.opacity(busy ? 0 : 1)
      if busy { ProgressView().tint(Color(TupaTokens.ColorValue.onInk)) }
    }
    .font(tupaFont(17, .medium, relativeTo: .body))
    .lineLimit(typeSize.isAccessibilitySize ? 2 : 1).minimumScaleFactor(0.7)
    .multilineTextAlignment(.center)
    .foregroundStyle(
      Color(enabled || busy ? TupaTokens.ColorValue.onInk : TupaTokens.ColorValue.muted))
    .frame(maxWidth: .infinity, minHeight: TupaTokens.Size.control + 4)
    // Its words can be read before it can be used.
    .background(
      Color(TupaTokens.ColorValue.ink).opacity(enabled || busy ? 1 : 0.1), in: .capsule)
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
      .background(.field, in: shape)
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
