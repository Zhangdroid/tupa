#if os(iOS)
  import SwiftUI
  import TupaTokens

  /// An action that cannot be undone and needs a long press. The button fills while it is held.
  public struct HoldButton: View {
    let title: String
    let action: () -> Void
    @State private var holding = false
    @State private var done = 0
    private let seconds = 0.9

    public init(_ title: String, action: @escaping () -> Void) {
      (self.title, self.action) = (title, action)
    }

    public var body: some View {
      Text(title)
        .foregroundStyle(.danger)
        .frame(maxWidth: .infinity, minHeight: TupaTokens.Size.control)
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
        .multilineTextAlignment(.center)
        .background(.field, in: .capsule)
        .clipShape(.capsule)
        .contentShape(.capsule)
        .onLongPressGesture(minimumDuration: seconds) {
          holding = false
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
