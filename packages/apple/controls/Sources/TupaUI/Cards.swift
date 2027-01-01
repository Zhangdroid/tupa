#if os(iOS)
  import SwiftUI
  import TupaTokens

  extension View {
    /// Something that lies on a page or a sheet and lets a little of it through.
    public func card(padding: CGFloat = 20) -> some View {
      frame(maxWidth: .infinity, alignment: .leading)
        .padding(padding)
        .background { CardSurface() }
    }

    /// The glass that every sheet is made of. The page shows through. A sheet to fill in is `calm`: in
    /// the light hardly anything shows behind its fields.
    public func glassSheet(calm: Bool = false) -> some View {
      environment(\.onGlass, true).modifier(SheetSurface(calm: calm))
    }

    /// For what a sheet shows that opens over a large picture, such as a wall or a photo. Through glass
    /// the picture would lie as stains behind the words, so the sheet is one plain color.
    public func coversPicture() -> some View { environment(\.coversPicture, true) }

    /// Lies on glass. The icons in it catch the light, so use this in place of `glassEffect`.
    public func onGlass(_ glass: Glass = .regular, in shape: some Shape) -> some View {
      environment(\.onGlass, true).glassEffect(glass, in: shape)
    }

    /// Puts a title or buttons above something that scrolls. It fades out below them, so nothing ever
    /// slides under the words, also where glass leaves no color to hide it.
    public func scrolls<Bar: View>(below bar: Bar) -> some View {
      VStack(spacing: 0) {
        bar
        mask {
          VStack(spacing: 0) {
            LinearGradient(colors: [.clear, .black], startPoint: .top, endPoint: .bottom)
              .frame(height: 12)
            Color.black
          }
          .ignoresSafeArea()
        }
      }
    }

    /// The same for buttons below something that scrolls.
    public func scrolls<Bar: View>(above bar: Bar) -> some View {
      VStack(spacing: 0) {
        mask {
          VStack(spacing: 0) {
            Color.black.ignoresSafeArea(edges: .top)
            LinearGradient(colors: [.black, .clear], startPoint: .top, endPoint: .bottom)
              .frame(height: 20)
          }
        }
        bar
      }
    }

    /// The parts of a screen that has just opened come in one after another.
    public func arrives(_ order: Int) -> some View { modifier(Arrival(order: order)) }
  }

  /// Small things in one line, as in a label on a card. Something that shows nothing right now, such
  /// as weather that is not known yet, takes no gap either. A plain `HStack` would leave one, and the
  /// label would have more room on one side than on the other.
  public struct Line: Layout {
    let spacing: CGFloat
    public init(spacing: CGFloat) { self.spacing = spacing }

    private func sizes(_ subviews: Subviews) -> [CGSize] {
      subviews.map { $0.sizeThatFits(.unspecified) }
    }
    public func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ())
      -> CGSize
    {
      let shown = sizes(subviews).filter { $0.width > 0 }
      let gaps = spacing * CGFloat(max(0, shown.count - 1))
      return CGSize(
        // A whole number comes back unchanged from the padding around it. A fraction may come back a
        // hair smaller, and then `ViewThatFits` measures one line and shows two.
        width: shown.reduce(gaps) { $0 + $1.width }.rounded(.up),
        height: shown.map(\.height).max() ?? 0)
    }
    public func placeSubviews(
      in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()
    ) {
      var x = bounds.minX
      for (subview, size) in zip(subviews, sizes(subviews)) {
        subview.place(at: CGPoint(x: x, y: bounds.midY), anchor: .leading, proposal: .unspecified)
        if size.width > 0 { x += size.width + spacing }
      }
    }
  }

  extension EnvironmentValues {
    @Entry var coversPicture = false
  }

  private struct SheetSurface: ViewModifier {
    let calm: Bool
    @Environment(\.coversPicture) private var coversPicture
    func body(content: Content) -> some View {
      content
        .presentationDragIndicator(.visible)
        .presentationCornerRadius(TupaTokens.Radius.sheet)
        .presentationBackground {
          SheetGlass(calm: calm, isPlain: coversPicture)
            .background(ClearBehind())
            .ignoresSafeArea()
            .allowsHitTesting(false)
        }
    }
  }

  private struct SheetGlass: View {
    let calm: Bool
    let isPlain: Bool
    @Environment(\.colorScheme) private var scheme
    var body: some View {
      if isPlain || (calm && scheme == .light) {
        // Glass turns patchy under white fields, so by day a form lies on one plain color.
        Rectangle().fill(.page)
      } else {
        Color.clear
          .glassEffect(
            .regular.tint(.page.opacity(0.45)), in: .rect(cornerRadius: TupaTokens.Radius.sheet))
      }
    }
  }

  /// What a field of a form lies on: the surface of the settings in the light, a brighter piece of
  /// the sheet in the dark.
  public struct FormFill: ShapeStyle {
    public func resolve(in environment: EnvironmentValues) -> Color {
      environment.colorScheme == .dark ? .field : .surface
    }
  }
  extension ShapeStyle where Self == FormFill {
    public static var formField: FormFill { FormFill() }
  }

  extension View {
    /// A row that goes on past its edge fades there, so nothing looks cut. Give the row its margins
    /// with `contentMargins`, and let it reach the edge of the sheet.
    public func softEnds(_ width: CGFloat = 22) -> some View { modifier(SoftEnds(width: width)) }
  }

  private struct SoftEnds: ViewModifier {
    let width: CGFloat
    @State private var hidden = [false, false]
    func body(content: Content) -> some View {
      content
        .onScrollGeometryChange(for: [Bool].self) {
          let left = $0.contentOffset.x + $0.contentInsets.leading
          let room = $0.contentSize.width + $0.contentInsets.leading + $0.contentInsets.trailing
          return [left > 2, room - left - $0.containerSize.width > 2]
        } action: { _, now in
          hidden = now
        }
        .mask {
          HStack(spacing: 0) {
            end(hidden[0], .leading, .trailing)
            Color.black
            end(hidden[1], .trailing, .leading)
          }
          // What rises above the row, such as a ring or a shadow, stays whole.
          .padding(.vertical, -12)
        }
        .animation(.easeOut(duration: 0.18), value: hidden)
    }
    private func end(_ fades: Bool, _ from: UnitPoint, _ to: UnitPoint) -> some View {
      LinearGradient(
        colors: [.black.opacity(fades ? 0 : 1), .black], startPoint: from, endPoint: to
      )
      .frame(width: width)
    }
  }

  /// In the dark a shadow says nothing, so a little brightness lifts the card off its sheet.
  private struct CardSurface: View {
    @Environment(\.colorScheme) private var scheme
    var body: some View {
      let shape = RoundedRectangle(cornerRadius: TupaTokens.Radius.card, style: .continuous)
      shape.fill(.surface).overlay { shape.fill(.field).opacity(scheme == .dark ? 0.4 : 0) }
    }
  }

  private struct Arrival: ViewModifier {
    let order: Int
    @State private var isHere = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    func body(content: Content) -> some View {
      content
        .blur(radius: isHere || reduceMotion ? 0 : 3)
        .opacity(isHere ? 1 : 0)
        .offset(y: isHere || reduceMotion ? 0 : 20)
        .onAppear {
          let motion: Animation =
            reduceMotion
            ? .easeOut(duration: 0.12) : .smooth(duration: 0.6).delay(0.08 + Double(order) * 0.07)
          withAnimation(motion) { isHere = true }
        }
    }
  }

  /// iOS lays an opaque view under every sheet, also when its background is clear. Without this the
  /// glass has only that to show.
  private struct ClearBehind: UIViewRepresentable {
    final class Probe: UIView {
      override func didMoveToWindow() {
        super.didMoveToWindow()
        clear()
      }
      override func layoutSubviews() {
        super.layoutSubviews()
        clear()
      }
      private func clear() {
        guard window != nil else { return }
        var view = superview
        while let next = view, !(next is UIWindow) {
          if next.backgroundColor != nil { next.backgroundColor = nil }
          view = next.superview
        }
      }
    }
    func makeUIView(context: Context) -> Probe { Probe() }
    func updateUIView(_ probe: Probe, context: Context) { probe.setNeedsLayout() }
  }

  /// Closes every open sheet and waits until they are gone. Call it before their page goes away, or
  /// iOS takes them off the screen in one frame.
  @MainActor public func closeSheets() async {
    let windows = UIApplication.shared.connectedScenes.compactMap {
      ($0 as? UIWindowScene)?.keyWindow
    }
    for root in windows.compactMap(\.rootViewController) where root.presentedViewController != nil {
      await withCheckedContinuation { done in root.dismiss(animated: true) { done.resume() } }
    }
  }

  extension View {
    /// Lets all screens of the app fade when it `isOut`, as after signing out. SwiftUI takes a
    /// navigation stack off the screen in one frame, so a picture of it fades out instead.
    public func fadesWhenLeft(_ isOut: Bool) -> some View {
      onChange(of: isOut) {
        guard isOut else { return }
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
          guard let window = scene.keyWindow,
            let old = window.snapshotView(afterScreenUpdates: false)
          else { continue }
          old.isUserInteractionEnabled = false
          old.accessibilityElementsHidden = true
          window.addSubview(old)
          UIView.animate(withDuration: 0.14, delay: 0, options: [.curveEaseOut]) {
            old.alpha = 0
          } completion: { _ in
            old.removeFromSuperview()
          }
        }
      }
    }
  }

  /// The name of a sheet, and the way out of it. Give it to `scrolls(below:)`.
  public struct SheetTitle: View {
    let title: String
    let close: String
    @Environment(\.dismiss) private var dismiss
    public init(_ title: String, close: String) { (self.title, self.close) = (title, close) }
    public var body: some View {
      HStack {
        Text(title).font(tupaFont(28, .bold, relativeTo: .title)).tracking(-0.4)
          .fixedSize(horizontal: false, vertical: true)
          // It stays in place above the page, so it grows less than the words below it.
          .dynamicTypeSize(...DynamicTypeSize.accessibility1)
          .accessibilityAddTraits(.isHeader)
        Spacer(minLength: 12)
        Button {
          dismiss()
        } label: {
          IconLabel(close, .close, size: 24)
        }
        .buttonStyle(.glass).buttonBorderShape(.circle).controlSize(.large)
      }
      .foregroundStyle(.ink)
      .padding(.leading, 26).padding(.trailing, 18).padding(.top, 20).padding(.bottom, 2)
    }
  }

  /// Cards below each other. When their sheet opens they trail behind it, each a little more than the
  /// one above.
  public struct CardStack<Content: View>: View {
    let content: Content
    public init(@ViewBuilder content: () -> Content) { self.content = content() }
    public var body: some View {
      VStack(spacing: 14) {
        Group(subviews: content) { cards in
          ForEach(Array(cards.enumerated()), id: \.element.id) { index, card in
            card.modifier(Trail(index: index))
          }
        }
      }
    }
  }

  private struct Trail: ViewModifier {
    let index: Int
    @State private var isHere = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    func body(content: Content) -> some View {
      content
        .offset(y: isHere || reduceMotion ? 0 : CGFloat(min(index, 4)) * 44)
        .onAppear {
          withAnimation(.spring(duration: 0.7, bounce: 0.16)) { isHere = true }
        }
    }
  }

  /// One line of a card: a thing, what is true about it, and what can be done.
  public struct SettingRow<Action: View>: View {
    let icon: TupaIcon?
    let lit: Bool
    let title: Text
    let detail: Text?
    let isProblem: Bool
    let hasLongAction: Bool
    let action: Action
    @Environment(\.dynamicTypeSize) private var typeSize

    /// The light in the icon is on while the thing is in use. `hasLongAction` lets a button with a
    /// few words go below the row where they do not fit beside it.
    public init(
      _ title: Text, detail: Text? = nil, icon: TupaIcon? = nil, lit: Bool = true,
      isProblem: Bool = false, hasLongAction: Bool = false,
      @ViewBuilder action: () -> Action = { EmptyView() }
    ) {
      (self.title, self.detail, self.icon) = (title, detail, icon)
      (self.lit, self.isProblem, self.hasLongAction) = (lit, isProblem, hasLongAction)
      self.action = action()
    }

    public var body: some View {
      Group {
        // With very large text the button goes below the words.
        if typeSize.isAccessibilitySize {
          VStack(alignment: .leading, spacing: 10) {
            symbol
            words
            action
          }
        } else if hasLongAction {
          // A long button, as in German, goes there too instead of squeezing them.
          ViewThatFits(in: .horizontal) {
            HStack(spacing: 14) {
              symbol
              words.frame(minWidth: 160, idealWidth: 160)
              action.fixedSize()
            }
            VStack(alignment: .trailing, spacing: 10) {
              HStack(spacing: 14) {
                symbol
                words
              }
              action
            }
          }
        } else {
          HStack(spacing: 14) {
            symbol
            words
            // The words wrap first. A choice such as "Japanese Yen" keeps its one line.
            action.layoutPriority(1)
          }
        }
      }
      .frame(minHeight: TupaTokens.Size.control)
    }

    @ViewBuilder private var symbol: some View {
      if let icon {
        TupaIconView(icon, lit: lit).frame(width: 28, height: 28)
          .animation(.easeOut(duration: 0.5), value: lit)
      }
    }

    private var words: some View {
      VStack(alignment: .leading, spacing: TupaTokens.Space.detail) {
        title.font(tupaFont(17, TupaTokens.Weight.label))
        if let detail {
          detail.font(tupaFont(14, TupaTokens.Weight.body, relativeTo: .footnote).leading(.loose))
            .foregroundStyle(isProblem ? .danger : .muted)
            .contentTransition(.opacity)
        }
      }
      .fixedSize(horizontal: false, vertical: true)
      .frame(maxWidth: .infinity, alignment: .leading)
      .accessibilityElement(children: .combine)
    }
  }

  extension View {
    /// Starts where the words of a `SettingRow` with an icon start.
    public func besideIcon() -> some View { modifier(BesideIcon()) }
  }

  private struct BesideIcon: ViewModifier {
    @Environment(\.dynamicTypeSize) private var typeSize
    func body(content: Content) -> some View {
      // Large text puts the words of a row below its icon.
      content.padding(.leading, typeSize.isAccessibilitySize ? 0 : 42)
    }
  }

  /// Something that people rarely need. One line says how it stands, and a tap opens the rest.
  public struct Fold<Content: View>: View {
    let icon: TupaIcon
    let lit: Bool
    let title: Text
    let summary: Text
    let content: Content
    @State private var isOpen = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    public init(
      _ title: Text, summary: Text, icon: TupaIcon, lit: Bool = true,
      @ViewBuilder content: () -> Content
    ) {
      (self.title, self.summary, self.icon, self.lit) = (title, summary, icon, lit)
      self.content = content()
    }

    public var body: some View {
      VStack(alignment: .leading, spacing: 0) {
        Button {
          withAnimation(reduceMotion ? nil : TupaTokens.Motion.morph) { isOpen.toggle() }
        } label: {
          SettingRow(title, detail: summary, icon: icon, lit: lit) {
            TupaIconView(.down).frame(width: 20, height: 20).foregroundStyle(.muted)
              .rotationEffect(.degrees(isOpen ? 180 : 0))
          }
          .padding(.vertical, 6)
          .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isOpen ? .isSelected : [])
        if isOpen {
          VStack(alignment: .leading, spacing: 12) { content }
            .padding(.top, 4).padding(.bottom, 16)
            // It waits until what glides away has left its place.
            .transition(
              .asymmetric(
                insertion: .opacity.animation(.easeOut(duration: 0.25).delay(0.14)),
                removal: .opacity.animation(.easeOut(duration: 0.1))))
        }
      }
      // What comes in never lies under the rows that still make room for it.
      .clipped()
      .sensoryFeedback(.selection, trigger: isOpen)
    }
  }

  /// A small action at the end of a row.
  public struct SoftButton: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    public init() {}
    public func makeBody(configuration: Configuration) -> some View {
      configuration.label
        .font(tupaFont(16, TupaTokens.Weight.label, relativeTo: .callout))
        .buttonWords()
        .foregroundStyle(.ink)
        .padding(.horizontal, 16)
        .frame(minHeight: TupaTokens.Size.touch)
        .background(.field, in: .capsule)
        .contentShape(.capsule)
        .opacity(enabled ? 1 : 0.4)
        .scaleEffect(configuration.isPressed && !reduceMotion ? 0.95 : 1)
        .animation(TupaTokens.Motion.lift, value: configuration.isPressed)
    }
  }

  /// A whole card that opens something. It gives way a little under the finger.
  public struct CardButton: ButtonStyle {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    public init() {}
    public func makeBody(configuration: Configuration) -> some View {
      configuration.label
        .contentShape(.rect(cornerRadius: TupaTokens.Radius.card))
        .scaleEffect(configuration.isPressed && !reduceMotion ? 0.975 : 1)
        .opacity(configuration.isPressed && reduceMotion ? 0.6 : 1)
        .animation(TupaTokens.Motion.lift, value: configuration.isPressed)
    }
  }

  /// A few choices next to each other. One light glides to the chosen one.
  public struct Segments<Value: Hashable>: View {
    let label: String
    let items: [(value: Value, label: String)]
    @Binding var selection: Value
    @Namespace private var space
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    public init(
      _ label: String, selection: Binding<Value>, items: [(value: Value, label: String)]
    ) {
      (self.label, self.items) = (label, items)
      _selection = selection
    }

    public var body: some View {
      HStack(spacing: 0) {
        ForEach(items, id: \.value) { item in
          let on = item.value == selection
          Button {
            withAnimation(reduceMotion ? nil : TupaTokens.Motion.morph) { selection = item.value }
          } label: {
            Text(item.label)
              .font(tupaFont(16, TupaTokens.Weight.label, relativeTo: .callout))
              .lineLimit(1).minimumScaleFactor(0.7)
              .padding(.horizontal, 6)
              .frame(maxWidth: .infinity, minHeight: TupaTokens.Size.touch)
              .background {
                if on {
                  Capsule().fill(.raised)
                    .shadow(color: .black.opacity(0.12), radius: 5, y: 2)
                    .matchedGeometryEffect(id: "on", in: space)
                }
              }
              .contentShape(.capsule)
          }
          .buttonStyle(.plain)
          .foregroundStyle(on ? .ink : .muted)
          .accessibilityAddTraits(on ? .isSelected : [])
        }
      }
      .padding(4)
      .background(.field, in: .capsule)
      .dynamicTypeSize(...DynamicTypeSize.accessibility1)
      .sensoryFeedback(.selection, trigger: selection)
      .accessibilityElement(children: .contain)
      .accessibilityLabel(label)
    }
  }
#endif
