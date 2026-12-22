#if os(iOS)
  import SwiftUI
  import TupaTokens

  /// Finds things while the words are typed.
  public struct SearchField: View {
    let label: String
    let clear: String
    @Binding var text: String
    let isActive: FocusState<Bool>.Binding
    /// `isActive` tells the page to make room for what is found.
    public init(
      _ label: String, text: Binding<String>, clear: String, isActive: FocusState<Bool>.Binding
    ) {
      (self.label, self.clear, self.isActive) = (label, clear, isActive)
      _text = text
    }

    public var body: some View {
      HStack(spacing: 10) {
        TupaIconView(.search).frame(width: 22, height: 22).foregroundStyle(.muted)
        TextField(label, text: $text, prompt: Text(label).foregroundStyle(Color.muted))
          .focused(isActive)
          .accessibilityLabel(label)
          .submitLabel(.search)
          .autocorrectionDisabled()
        if !text.isEmpty {
          Button {
            text = ""
          } label: {
            IconLabel(clear, .close, size: 20)
              .frame(width: TupaTokens.Size.touch, height: TupaTokens.Size.touch)
              .contentShape(.rect)
          }
          .buttonStyle(.plain).foregroundStyle(.muted)
        }
      }
      .padding(.leading, 16).padding(.trailing, text.isEmpty ? 16 : 4)
      .frame(minHeight: TupaTokens.Size.control)
      .background(.field, in: .capsule)
      .contentShape(.capsule)
      .onTapGesture { isActive.wrappedValue = true }
    }
  }
#endif
