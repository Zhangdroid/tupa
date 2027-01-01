#if os(iOS)
  import SwiftUI
  // An app that uses these controls draws the same icons.
  @_exported import TupaIcons
  @_exported import TupaCovers
  import TupaTokens

  /// The one main action of a screen.
  public struct PrimaryButton: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    public init() {}
    public func makeBody(configuration: Configuration) -> some View {
      configuration.label
        .font(tupaFont(17, TupaTokens.Weight.emphasis))
        .foregroundStyle(enabled ? .onInk : .muted)
        .buttonWords()
        .padding(.horizontal, 26).padding(.vertical, 8)
        .frame(maxWidth: .infinity, minHeight: TupaTokens.Size.control + 4)
        // Its words can be read before it can be used.
        .background(.ink.opacity(enabled ? 1 : 0.1), in: .capsule)
        .scaleEffect(configuration.isPressed && !reduceMotion ? 0.97 : 1)
        .animation(TupaTokens.Motion.lift, value: configuration.isPressed)
    }
  }

  /// Text that can be tapped. It dims while pressed and is as tall as a finger.
  public struct QuietButton: ButtonStyle {
    public init() {}
    public func makeBody(configuration: Configuration) -> some View {
      configuration.label
        .font(tupaFont(16, TupaTokens.Weight.label, relativeTo: .callout))
        .buttonWords()
        .foregroundStyle(.ink)
        .frame(minHeight: TupaTokens.Size.touch)
        .contentShape(.rect)
        .opacity(configuration.isPressed ? 0.5 : 1)
    }
  }

  /// A whole row that can be tapped.
  public struct RowButton: ButtonStyle {
    public init() {}
    public func makeBody(configuration: Configuration) -> some View {
      configuration.label
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(.rect)
        .opacity(configuration.isPressed ? 0.5 : 1)
        .animation(TupaTokens.Motion.lead, value: configuration.isPressed)
    }
  }

  /// A card or a picture that can be tapped. It gives way a little under the finger.
  public struct PressButton: ButtonStyle {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    public init() {}
    public func makeBody(configuration: Configuration) -> some View {
      configuration.label
        .contentShape(.rect)
        .scaleEffect(configuration.isPressed && !reduceMotion ? 0.975 : 1)
        .opacity(configuration.isPressed && reduceMotion ? 0.6 : 1)
        .animation(TupaTokens.Motion.lift, value: configuration.isPressed)
    }
  }

  /// Says what belongs in an empty place, and offers to add it.
  public struct EmptyNote: View {
    let title: String
    let detail: String?
    let action: String?
    let perform: () -> Void
    public init(
      _ title: String, detail: String? = nil, action: String? = nil,
      perform: @escaping () -> Void = {}
    ) {
      self.title = title
      self.detail = detail
      self.action = action
      self.perform = perform
    }
    public var body: some View {
      VStack(alignment: .leading, spacing: 6) {
        Text(title).font(tupaFont(20, TupaTokens.Weight.emphasis, relativeTo: .title3))
        if let detail {
          Text(detail).font(tupaFont(16, relativeTo: .callout)).foregroundStyle(.muted)
        }
        if let action {
          Button(action, action: perform)
            .glassCapsule().controlSize(.large)
            .font(tupaFont(16, TupaTokens.Weight.label, relativeTo: .callout))
            .padding(.top, 12)
        }
      }
      .padding(.vertical, 24)
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }

  /// Pages of glass at the bottom, with a button that opens what can be added.
  public struct Dock<Page: Hashable, AddItems: View>: View {
    let pages: [(page: Page, label: String)]
    @Binding var selection: Page
    let addLabel: String
    let addItems: AddItems
    @Namespace private var space
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.colorScheme) private var scheme
    @Environment(\.standsOnPhoto) private var onPhoto
    /// A photo can be anything from snow to night, so the glass brings its own color.
    private var glass: Glass { onPhoto ? .overPhoto : .regular }

    public init(
      _ pages: [(page: Page, label: String)], selection: Binding<Page>, addLabel: String,
      @ViewBuilder add: () -> AddItems
    ) {
      self.pages = pages
      _selection = selection
      self.addLabel = addLabel
      addItems = add()
    }

    public var body: some View {
      GlassEffectContainer(spacing: 10) {
        HStack(spacing: 10) {
          HStack(spacing: 0) {
            ForEach(pages, id: \.page) { item in
              let on = item.page == selection
              Button {
                withAnimation(reduceMotion ? nil : TupaTokens.Motion.morph) {
                  selection = item.page
                }
              } label: {
                Text(item.label)
                  .font(tupaFont(16, TupaTokens.Weight.label, relativeTo: .callout))
                  .lineLimit(1).minimumScaleFactor(0.7)
                  .frame(maxWidth: .infinity, minHeight: 48)
                  .background {
                    if on {
                      Capsule().fill(.ink.opacity(0.1)).matchedGeometryEffect(id: "on", in: space)
                    }
                  }
                  .contentShape(.capsule)
              }
              .buttonStyle(.plain)
              .foregroundStyle(on ? .ink : .muted)
              .accessibilityAddTraits(on ? .isSelected : [])
            }
          }
          .padding(6)
          // Interactive glass would take taps from the open menu, which lies on top of it.
          .onGlass(glass, in: .capsule)
          PlusMenu(addLabel) { addItems }
        }
      }
      .dynamicTypeSize(...DynamicTypeSize.accessibility1)
      .sensoryFeedback(.selection, trigger: selection)
      .padding(.horizontal, 20)
      .frame(maxWidth: .infinity)
      // The page fades out behind the dock, so no half lines show around the glass.
      .background {
        LinearGradient(
          stops: [
            .init(color: .page.opacity(0), location: 0),
            .init(color: .page.opacity(0.96), location: 0.3),
            .init(color: .page, location: 1),
          ], startPoint: .top, endPoint: .bottom
        )
        .padding(.top, -44)
        // Over a photo, the shade stays dark in both schemes.
        .environment(\.colorScheme, onPhoto ? .dark : scheme)
        .ignoresSafeArea(edges: .bottom)
        .allowsHitTesting(false)
      }
    }
  }

  /// The one plus of an app, at the bottom right, over a page that scrolls behind it.
  public struct PlusButton: View {
    let label: String
    let action: () -> Void
    @Environment(\.standsOnPhoto) private var onPhoto
    public init(_ label: String, action: @escaping () -> Void) {
      (self.label, self.action) = (label, action)
    }
    public var body: some View {
      Button(action: action) {
        TupaIconView(.plus).frame(width: 26).frame(width: 60, height: 60).contentShape(.circle)
      }
      .buttonStyle(.plain)
      .onGlass((onPhoto ? Glass.overPhoto : .regular).interactive(), in: .circle)
      .accessibilityLabel(label)
    }
  }

  /// The one plus of an app, at the bottom right. It opens what can be added.
  public struct PlusMenu<Items: View>: View {
    let label: String
    let items: Items
    @Environment(\.standsOnPhoto) private var onPhoto
    public init(_ label: String, @ViewBuilder items: () -> Items) {
      self.label = label
      self.items = items()
    }
    public var body: some View {
      Menu {
        items
      } label: {
        TupaIconView(.plus).frame(width: 26)
          .frame(width: 60, height: 60)
          .contentShape(.circle)
      }
      .menuOrder(.fixed)
      .tint(.ink)
      .onGlass(
        (onPhoto ? Glass.overPhoto : .regular).interactive(), in: .circle
      )
      .accessibilityLabel(label)
    }
  }

  /// A still picture of a scene, where a photo would stand.
  public struct SceneCover: View {
    let scene: String
    let shape: CoverShape
    @State private var image: UIImage?
    private static let known = NSCache<NSURL, UIImage>()
    public init(_ scene: String, _ shape: CoverShape) { (self.scene, self.shape) = (scene, shape) }
    public var body: some View {
      let file = coverAddress(scene, shape)
      Color.stone
        .overlay {
          // What a card has loaded is there at once when its page opens.
          if let image = file.flatMap({ Self.known.object(forKey: $0 as NSURL) }) ?? image {
            Image(uiImage: image).resizable().scaledToFill()
          }
        }
        .clipped()
        .task(id: file) {
          guard let file, Self.known.object(forKey: file as NSURL) == nil else { return }
          image = await UIImage(contentsOfFile: file.path)?.byPreparingForDisplay()
          if let image { Self.known.setObject(image, forKey: file as NSURL) }
        }
        .accessibilityHidden(true)
    }
  }

  extension EnvironmentValues {
    /// A photo fills the page behind.
    @Entry public var standsOnPhoto = false
  }

  extension Glass {
    /// Dark enough for light words on any photo, and clear enough to see the place through it.
    public static var overPhoto: Glass { .regular.tint(.shade.opacity(0.24)) }
  }

  /// A short message above the dock, with a way back.
  @MainActor @Observable public final class Toasts {
    struct Toast: Equatable {
      let id = UUID()
      let text: String
      let undoLabel: String
      let undo: (@MainActor () -> Void)?
      static func == (a: Toast, b: Toast) -> Bool { a.id == b.id }
    }
    var current: Toast?
    public init() {}
    public func show(
      _ text: String, undoLabel: String = "", undo: (@MainActor () -> Void)? = nil
    ) {
      current = Toast(text: text, undoLabel: undoLabel, undo: undo)
      AccessibilityNotification.Announcement(text).post()
    }
    /// The page that the message is about has gone.
    public func hide() { current = nil }
  }

  public struct ToastView: View {
    @Environment(Toasts.self) private var toasts
    @Environment(\.standsOnPhoto) private var onPhoto
    public init() {}
    public var body: some View {
      ZStack {
        if let toast = toasts.current {
          HStack(spacing: 18) {
            // A long message takes a second line, clear of the round corners.
            Text(toast.text).padding(.vertical, 10)
            if let undo = toast.undo {
              Button(toast.undoLabel) {
                toasts.current = nil
                undo()
              }
              .fontWeight(.bold)
            }
          }
          .font(tupaFont(15, TupaTokens.Weight.label, relativeTo: .subheadline))
          .foregroundStyle(.ink)
          .padding(.horizontal, 20)
          .frame(minHeight: 48)
          .onGlass(
            // It lies over other words, so little of them may show.
            .regular.tint(onPhoto ? .shade.opacity(0.72) : .page.opacity(0.8)).interactive(),
            in: .rect(cornerRadius: 24)
          )
          .padding(.horizontal, 16)
          .transition(.move(edge: .bottom).combined(with: .opacity))
          .task(id: toast.id) {
            try? await Task.sleep(for: .seconds(Self.stay(toast)))
            if !Task.isCancelled, toasts.current == toast { toasts.current = nil }
          }
        }
      }
      .animation(TupaTokens.Motion.morph, value: toasts.current)
    }

    /// Whoever listens to the screen or steps through it needs longer to reach the button.
    private static func stay(_ toast: Toasts.Toast) -> Double {
      if let seconds = noticeSecondsForTests { return seconds }
      if UIAccessibility.isVoiceOverRunning || UIAccessibility.isSwitchControlRunning { return 60 }
      return toast.undo == nil ? 6 : 8
    }
  }

  /// A test on a slow computer starts the app with `-TupaNoticeSeconds 600`, or a notice would be gone
  /// before it looks.
  var noticeSecondsForTests: Double? {
    let wanted = UserDefaults.standard.double(forKey: "TupaNoticeSeconds")
    return wanted > 0 ? wanted : nil
  }
#endif
