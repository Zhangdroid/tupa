#if os(iOS)
  import SwiftUI
  import TupaTokens

  /// An action that cannot be undone and needs a long press. The button fills while it is held.
  public struct HoldButton: View {
    let title: String
    let small: Bool
    let action: () -> Void
    @State private var holding = false
    @State private var done = 0
    @Environment(\.dynamicTypeSize) private var typeSize
    private let seconds = 0.9

    /// `small` is for the end of a row.
    public init(_ title: String, small: Bool = false, action: @escaping () -> Void) {
      (self.title, self.small, self.action) = (title, small, action)
    }

    public var body: some View {
      Text(title)
        .foregroundStyle(.danger)
        .padding(.horizontal, 16)
        .frame(
          maxWidth: small ? nil : .infinity,
          minHeight: small ? TupaTokens.Size.touch : TupaTokens.Size.control)
        .overlay {
          Text(title)
            .foregroundStyle(Color(TupaTokens.ColorValue.onPhoto))
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Color(TupaTokens.ColorValue.dangerFill))
            .mask {
              Rectangle().scaleEffect(x: holding ? 1 : 0, anchor: .leading)
            }
            .accessibilityHidden(true)
        }
        .font(tupaFont(16, .semibold, relativeTo: .callout))
        // Beside words it is a small button. Across the card it may say in two lines what to do.
        .lineLimit(small && !typeSize.isAccessibilitySize ? 1 : nil).minimumScaleFactor(0.7)
        .multilineTextAlignment(.center)
        .background(.field, in: .capsule)
        .clipShape(.capsule)
        .contentShape(.capsule)
        .onLongPressGesture(minimumDuration: seconds) {
          withAnimation(TupaTokens.Motion.lead) { holding = false }
          done += 1
          action()
        } onPressingChanged: { pressing in
          // A gesture turns off animations that only watch a value.
          withAnimation(pressing ? .linear(duration: seconds) : TupaTokens.Motion.lead) {
            holding = pressing
          }
        }
        .sensoryFeedback(.warning, trigger: done)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(title)
        .accessibilityAddTraits(.isButton)
    }
  }
#endif
