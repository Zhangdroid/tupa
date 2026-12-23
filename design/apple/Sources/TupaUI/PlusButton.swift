#if os(iOS)
  import SwiftUI
  import TupaIcons
  import TupaTokens

  extension View {
    /// The one plus of an app, at the bottom right, for an app with one thing to add. The page fades
    /// out behind it, so no half lines show around the glass.
    public func plusButton(_ label: String, action: @escaping () -> Void) -> some View {
      stands {
        Button(action: action) {
          TupaIconView(.plus).frame(width: 26).frame(width: 60, height: 60).contentShape(.circle)
        }
        .buttonStyle(.plain)
        .glassEffect(.regular.interactive(), in: .circle)
        .accessibilityLabel(label)
      }
    }

    /// The same for an app with several things to add. `items` are the rows of its menu. It steps
    /// aside with `isHidden`, such as while someone types and needs the room above the keyboard.
    public func plusMenu<Items: View>(
      _ label: String, isHidden: Bool = false, @ViewBuilder items: () -> Items
    ) -> some View {
      let menu = PlusMenu(label, items: items)
      return stands(isHidden: isHidden) { menu }
    }

    private func stands<Plus: View>(isHidden: Bool = false, @ViewBuilder _ plus: () -> Plus)
      -> some View
    {
      let plus = plus()
      return safeAreaInset(edge: .bottom, spacing: 0) {
        if !isHidden {
          plus
            .padding(.horizontal, 20)
            .frame(maxWidth: .infinity, alignment: .trailing)
            .background {
              LinearGradient(
                stops: [
                  // Slow at both ends, so no edge shows, and whole below the upper edge of the plus.
                  .init(color: .page.opacity(0), location: 0),
                  .init(color: .page.opacity(0.15), location: 0.15),
                  .init(color: .page.opacity(0.5), location: 0.3),
                  .init(color: .page.opacity(0.85), location: 0.45),
                  .init(color: .page, location: 0.6),
                ], startPoint: .top, endPoint: .bottom
              )
              .padding(.top, -64)
              .ignoresSafeArea(edges: .bottom)
              .allowsHitTesting(false)
            }
            .transition(.opacity)
        }
      }
      .animation(.easeOut(duration: 0.2), value: isHidden)
    }
  }
#endif
