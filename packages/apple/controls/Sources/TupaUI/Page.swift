#if os(iOS)
  import SwiftUI
  import TupaTokens

  /// The line that a picture stands on. It fades at both ends, and no grain lies below it.
  public struct Ground: View {
    @Environment(SceneHost.self) private var host: SceneHost?
    @State private var id = UUID()
    public init() {}
    public var body: some View {
      Rectangle().fill(.ink).opacity(0.2).frame(height: 1)
        .mask {
          LinearGradient(
            stops: [
              .init(color: .clear, location: 0), .init(color: .black, location: 0.12),
              .init(color: .black, location: 0.88), .init(color: .clear, location: 1),
            ], startPoint: .leading, endPoint: .trailing)
        }
        .onGeometryChange(for: CGFloat.self) { $0.frame(in: .global).minY } action: {
          host?.ground($0, of: id)
        }
        .onDisappear { host?.ground(nil, of: id) }
        .accessibilityHidden(true)
    }
  }

  /// Where the next page lies, seen from this one.
  public enum PageStep { case deeper, back, beside }

  extension AnyTransition {
    /// The old words leave at once, the new ones glide a short way, as `packages/shared/design/language.md` says.
    public static func page(_ step: PageStep, reduceMotion: Bool) -> AnyTransition {
      if reduceMotion { return .opacity.animation(.easeOut(duration: 0.12)) }
      let shift: CGFloat = switch step {
      case .deeper: 28
      case .back: -28
      case .beside: 0
      }
      return .asymmetric(
        insertion: .opacity.combined(with: .offset(x: shift))
          .animation(.easeOut(duration: 0.3).delay(0.1)),
        removal: .opacity.animation(.easeOut(duration: 0.14)))
    }
  }
#endif
