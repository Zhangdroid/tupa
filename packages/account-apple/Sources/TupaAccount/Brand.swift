#if os(iOS)
  import SwiftUI
  import TupaTokens

  /// The Tupa mark and name with the name of the app, at the top left of its first screen. The house is
  /// strong, and the room in it steps back.
  public struct Brand: View {
    let app: String
    @Environment(\.colorScheme) private var scheme
    public init(_ app: String) { self.app = app }

    public var body: some View {
      HStack(spacing: 12) {
        mark.resizable().frame(width: 40, height: 40)
          .clipShape(.rect(cornerRadius: 11, style: .continuous))
          .shadow(color: .shade.opacity(0.12), radius: 6, y: 3)
        Text("\(Text(verbatim: "Tupa").font(tupaFont(21, .bold, relativeTo: .title3))) \(app)")
          .font(tupaFont(21, relativeTo: .title3)).tracking(-0.4)
      }
      .foregroundStyle(.ink)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(Text(verbatim: "Tupa \(app)"))
    }

    private var mark: Image {
      let image = UIImage(
        named: scheme == .dark ? "tupa-mark-dark" : "tupa-mark", in: .module, with: nil)
      return Image(uiImage: image ?? UIImage())
    }
  }
#endif
