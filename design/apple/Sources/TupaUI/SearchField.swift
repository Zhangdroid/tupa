#if os(iOS)
  import SwiftUI
  import TupaTokens

  /// Finds things while the words are typed.
  public struct SearchField: View {
    let label: String
    @Binding var text: String
    let isActive: FocusState<Bool>.Binding
    /// A button that ends the search belongs beside it.
    public init(
      _ label: String, text: Binding<String>, isActive: FocusState<Bool>.Binding
    ) {
      (self.label, self.isActive) = (label, isActive)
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
      }
      .padding(.horizontal, 16)
      .frame(minHeight: TupaTokens.Size.control)
      .background(.field, in: .capsule)
      .contentShape(.capsule)
      .onTapGesture { isActive.wrappedValue = true }
    }
  }
#endif
