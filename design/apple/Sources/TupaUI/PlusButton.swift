#if os(iOS)
  import SwiftUI
  import TupaIcons
  import TupaTokens

  extension View {
    /// The one plus of an app, at the bottom right, for an app with one thing to add. The page fades
    /// out behind it, so no half lines show around the glass.
    public func plusButton(_ label: String, action: @escaping () -> Void) -> some View {
      safeAreaInset(edge: .bottom, spacing: 0) {
        Button(action: action) {
          TupaIconView(.plus).frame(width: 26).frame(width: 60, height: 60).contentShape(.circle)
        }
        .buttonStyle(.plain)
        .glassEffect(.regular.interactive(), in: .circle)
        .accessibilityLabel(label)
        .padding(.horizontal, 20)
        .frame(maxWidth: .infinity, alignment: .trailing)
        .background {
          LinearGradient(
            stops: [
              .init(color: .page.opacity(0), location: 0),
              .init(color: .page.opacity(0.96), location: 0.3), .init(color: .page, location: 1),
            ], startPoint: .top, endPoint: .bottom
          )
          .padding(.top, -44)
          .ignoresSafeArea(edges: .bottom)
          .allowsHitTesting(false)
        }
      }
    }
  }
#endif
