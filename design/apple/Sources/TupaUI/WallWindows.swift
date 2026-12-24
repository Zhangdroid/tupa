#if os(iOS)
  import SwiftUI
  // An app that lights windows also says how bright they are.
  @_exported import TupaScenes
  import TupaTokens

  /// One window of a `Wall`: a scene or someone in an arched opening, and below it on quiet stone a
  /// name and one line about it. The wall draws what is in the opening, in its own grain. Put it in a
  /// button with `WindowButton`.
  public struct WallWindow: View {
    let name: String?
    let detail: String
    let tall: CGFloat?
    let view: WallView?
    @Environment(\.isWindowPressed) private var isPressed

    /// Without `tall` the opening takes the height that is left, beside a stack of smaller ones.
    public init(_ view: WallView?, _ name: String, detail: String, tall: CGFloat?) {
      (self.view, self.name, self.detail, self.tall) = (view, name, detail, tall)
    }
    public init(_ icon: TupaIcon, _ name: String, detail: String, tall: CGFloat = 84) {
      self.init(.scene(icon.rawValue), name, detail: detail, tall: tall)
    }

    /// Only a picture. What it stands for is written right beside the wall.
    public init(_ view: WallView?, tall: CGFloat?) {
      (self.view, self.name, self.detail, self.tall) = (view, nil, "", tall)
    }

    public var body: some View {
      VStack(spacing: 0) {
        Opening(tall: tall) {
          Color.clear.wallOpening(view, isPressed: isPressed)
        }
        if let name {
          VStack(spacing: 1) {
            // Several words may take two lines. A single one gets smaller, so that it never breaks.
            Text(name).font(tupaFont(14, .semibold, relativeTo: .subheadline))
              .lineLimit(name.contains(" ") ? 2 : 1)
              .fixedSize(horizontal: false, vertical: true)
            Text(detail).font(tupaFont(13, relativeTo: .footnote)).opacity(0.84)
              .monospacedDigit().contentTransition(.numericText())
          }
          .lineLimit(1).minimumScaleFactor(0.62)
          .multilineTextAlignment(.center)
          .padding(.vertical, 7).padding(.horizontal, 3)
          .frame(maxWidth: .infinity, minHeight: 50)
          .foregroundStyle(Color.onWall)
          .wallBand()
        }
      }
      .contentShape(.rect)
    }
  }

  /// The view in the window comes a little closer under the finger. The wall stands still.
  public struct WindowButton: ButtonStyle {
    public init() {}
    public func makeBody(configuration: Configuration) -> some View {
      configuration.label.environment(\.isWindowPressed, configuration.isPressed)
    }
  }

  extension EnvironmentValues {
    @Entry var isWindowPressed = false
  }

  /// Windows in even rows, for the inside of a `Wall`. `content` receives how tall each opening is.
  /// Nothing scrolls sideways: everything there is can be seen at once.
  public struct WindowRows<Item: Identifiable, Content: View>: View {
    let items: [Item]
    let most: Int?
    let content: (_ item: Item, _ tall: CGFloat) -> Content
    @Environment(\.dynamicTypeSize) private var typeSize

    public init(
      _ items: [Item], most: Int? = nil,
      @ViewBuilder content: @escaping (_ item: Item, _ tall: CGFloat) -> Content
    ) { (self.items, self.most, self.content) = (items, most, content) }

    public var body: some View {
      let most = most ?? (typeSize > .xLarge ? 3 : 4)
      // Four at most, so that a word such as "Documents" stays whole.
      let count = max(1, (items.count + most - 1) / most)
      // The rows share what does not divide, so none holds a single window.
      let (each, more) = (items.count / count, items.count % count)
      let widest = each + (more > 0 ? 1 : 0)
      let tall: CGFloat = widest > 3 ? 92 : 104
      VStack(spacing: 6) {
        ForEach(0..<count, id: \.self) { row in
          let from = row * each + min(row, more)
          HStack(alignment: .top, spacing: 2) {
            ForEach(items[from..<from + each + (row < more ? 1 : 0)]) { item in
              content(item, tall)
            }
          }
        }
      }
      .padding(.top, 18).padding(.horizontal, 6)
      .dynamicTypeSize(...DynamicTypeSize.accessibility1)
    }
  }

  /// Gives the opening its share of the width and puts it in the middle.
  private struct Opening: Layout {
    let tall: CGFloat?
    private func size(_ proposal: ProposedViewSize) -> CGSize {
      CGSize(width: proposal.width ?? 72, height: tall ?? proposal.height ?? 120)
    }
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
      size(proposal)
    }
    func placeSubviews(
      in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()
    ) {
      // A large one is as wide as an arch of its height looks well.
      let most = tall == nil ? bounds.height * 0.72 : min(112, bounds.height * 0.94)
      let width = min(bounds.width * (tall == nil ? 0.84 : 0.74), most)
      for view in subviews {
        view.place(
          at: CGPoint(x: bounds.midX, y: bounds.minY), anchor: .top,
          proposal: ProposedViewSize(width: width, height: bounds.height))
      }
    }
  }

  extension Color {
    // design: words and icons on the green stone, the same in both schemes, as in the web's wall.
    public static let onWall = Color(red: 0.914, green: 0.937, blue: 0.902)
  }
#endif
