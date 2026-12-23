#if os(iOS)
  import SwiftUI
  // An app that lights windows also says how bright they are.
  @_exported import TupaScenes
  import TupaTokens

  /// One window of a `Wall`: an icon in an arched opening, and below it on quiet stone a name and one
  /// line about it. Put it in a button with `WindowButton`.
  public struct WallWindow<Inside: View>: View {
    let name: String
    let detail: String
    let tall: CGFloat?
    let inside: Inside

    /// Without `tall` the opening takes the height that is left, beside a stack of smaller ones.
    /// What is `inside` stands on the sill.
    public init(
      _ name: String, detail: String, tall: CGFloat?, @ViewBuilder inside: () -> Inside
    ) {
      (self.name, self.detail, self.tall, self.inside) = (name, detail, tall, inside())
    }

    public var body: some View {
      VStack(spacing: 0) {
        Opening(tall: tall) {
          inside.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom).wallOpening()
        }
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
      .contentShape(.rect)
    }
  }

  extension WallWindow where Inside == WindowIcon {
    /// `isLit` colors the icon for a window with its lamp on.
    public init(_ icon: TupaIcon, _ name: String, detail: String, isLit: Bool, tall: CGFloat = 84) {
      self.init(name, detail: detail, tall: tall) {
        WindowIcon(icon: icon, isLit: isLit, tall: tall)
      }
    }
  }

  public struct WindowIcon: View {
    let icon: TupaIcon
    let isLit: Bool
    let tall: CGFloat
    @Environment(\.isWindowPressed) private var isPressed
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    /// The lights on the sill stay clear of it.
    private var size: CGFloat { tall < 90 ? 30 : 34 }

    public var body: some View {
      TupaIconView(
        icon, light: isLit ? TupaTokens.ColorValue.lit : TupaTokens.ColorValue.glow
      )
      .environment(\.onGlass, false)
      .frame(width: size, height: size)
      .foregroundStyle(
        isLit
          ? Color(TupaTokens.ColorValue.glow).mix(with: .white, by: 0.5) : Color.onWall
      )
      .animation(.easeOut(duration: 0.35), value: isLit)
      .offset(y: isPressed && !reduceMotion ? -3 : 0)
      .opacity(isPressed && reduceMotion ? 0.6 : 1)
      .animation(TupaTokens.Motion.lift, value: isPressed)
      .padding(.bottom, tall * 0.37)
      .accessibilityHidden(true)
    }
  }

  /// The thing in the window lifts a little under the finger. The wall stands still.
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
    let content: (_ item: Item, _ tall: CGFloat) -> Content
    @Environment(\.dynamicTypeSize) private var typeSize

    public init(
      _ items: [Item], @ViewBuilder content: @escaping (_ item: Item, _ tall: CGFloat) -> Content
    ) { (self.items, self.content) = (items, content) }

    public var body: some View {
      let most = typeSize > .xLarge ? 3 : 4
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
