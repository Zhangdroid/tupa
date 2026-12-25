#if os(iOS)
  import SwiftUI
  import TupaTokens

  /// Finds things while the words are typed.
  public struct SearchField: View {
    let label: String
    @Binding var text: String
    let isActive: FocusState<Bool>.Binding
    let clear: String?
    /// A button that ends the search belongs beside it. Without one, `clear` names the button inside
    /// that empties it.
    public init(
      _ label: String, text: Binding<String>, isActive: FocusState<Bool>.Binding,
      clear: String? = nil
    ) {
      (self.label, self.isActive, self.clear) = (label, isActive, clear)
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
        if let clear, !text.isEmpty {
          Button {
            text = ""
            isActive.wrappedValue = true
          } label: {
            TupaIconView(.close).frame(width: 20, height: 20).foregroundStyle(.muted)
              .frame(width: 44, height: 44).contentShape(.rect)
          }
          .buttonStyle(.plain)
          .accessibilityLabel(clear)
          .padding(.trailing, -12)
        }
      }
      .padding(.horizontal, 16)
      .frame(minHeight: TupaTokens.Size.control)
      .background(.field, in: .capsule)
      .contentShape(.capsule)
      .onTapGesture { isActive.wrappedValue = true }
    }
  }
#endif
