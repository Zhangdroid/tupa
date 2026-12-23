#if os(iOS)
  import SwiftUI
  import TupaTokens

  /// The icon of the app and its name after the name of the house, at the top left of its first screen.
  /// The house is strong, and the room in it steps back. The main app is the house itself, so it names
  /// no room and shows the lit door. A note, such as the day, stands below the name.
  public struct Brand: View {
    let app: String?
    let note: String?
    @Environment(\.colorScheme) private var scheme
    public init(_ app: String? = nil, note: String? = nil) { (self.app, self.note) = (app, note) }

    public var body: some View {
      HStack(spacing: 12) {
        mark.resizable().frame(width: 40, height: 40)
          .clipShape(.rect(cornerRadius: 11, style: .continuous))
          .shadow(color: .shade.opacity(0.12), radius: 6, y: 3)
        VStack(alignment: .leading, spacing: 0) {
          let tupa = Text(verbatim: "Tupa").font(tupaFont(21, .bold, relativeTo: .title3))
          (app.map { Text("\(tupa) \($0)") } ?? tupa)
            .font(tupaFont(21, relativeTo: .title3)).tracking(-0.4)
          if let note {
            Text(verbatim: note).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
          }
        }
      }
      .foregroundStyle(.ink)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(Text(verbatim: [name, note].compactMap(\.self).joined(separator: ", ")))
      .accessibilityAddTraits(.isHeader)
    }

    private var name: String { ["Tupa", app].compactMap(\.self).joined(separator: " ") }

    private var mark: Image {
      if app != nil, let icon = Self.icon { return Image(uiImage: icon) }
      let image = UIImage(
        named: scheme == .dark ? "tupa-mark-dark" : "tupa-mark", in: .module, with: nil)
      return Image(uiImage: image ?? UIImage())
    }

    /// The icon on the home screen, which Xcode also puts into the app as a file of its own.
    private static let icon: UIImage? = {
      let icons = Bundle.main.object(forInfoDictionaryKey: "CFBundleIcons") as? [String: Any]
      let primary = icons?["CFBundlePrimaryIcon"] as? [String: Any]
      let files = primary?["CFBundleIconFiles"] as? [String]
      return files?.last.flatMap { UIImage(named: $0) }
    }()
  }
#endif
