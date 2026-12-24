#if os(iOS)
  import SwiftUI
  import TupaAccount
  import TupaMessages
  import TupaScenes
  import TupaTokens
  import TupaUI

  /// The first pages of an app, which lead into signing in. One picture changes shape between them.
  /// The last page and the sign-in are the same in every app. Put it behind nothing but a
  /// `SceneBackdrop`, and show it while nobody is signed in.
  public struct Onboarding: View {
    public struct Page {
      let title: String
      let detail: String
      let scene: SceneName
      let example: AnyView?
      /// `title` has its main words between asterisks. `example` is one real card of the app that
      /// people can try. It stands in the picture.
      public init(_ title: String, detail: String, scene: SceneName, example: AnyView? = nil) {
        (self.title, self.detail, self.scene, self.example) = (title, detail, scene, example)
      }
    }

    let app: String
    let pages: [Page]
    let t: Messages
    let samples: (() -> Void)?
    /// Someone who has seen the pages and signs out only wants to sign in again.
    @AppStorage("tupa.onboarded") private var isKnown = false
    @State private var index = 0
    /// How far a finger has dragged the picture towards the next page.
    @State private var turning: CGFloat = 0
    /// Where the words are between the pages.
    @State private var reading: CGFloat = 0
    @State private var signingIn: Bool?
    /// Everything comes in when the app opens.
    @State private var isHere = false
    /// The first showing has nothing to come back from.
    @State private var returning = false
    @State private var scroll = ScrollPosition()
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var typeSize

    /// `home` stands on the last page and stays for signing in. `samples` opens the app with
    /// examples.
    public init(
      app: String, pages: [Page], home: SceneName, messages: Messages, samples: (() -> Void)? = nil
    ) {
      self.app = app
      self.pages =
        pages
        + [Page(messages("front.own.title"), detail: messages("front.own.body"), scene: home)]
      t = messages
      self.samples = samples
    }

    public var body: some View {
      ZStack {
        if signingIn ?? isKnown {
          signIn.transition(.page(.deeper, reduceMotion: reduceMotion))
        } else {
          intro.transition(.page(returning ? .back : .beside, reduceMotion: reduceMotion))
        }
      }
      .animation(TupaTokens.Motion.morph, value: signingIn ?? isKnown)
      .onChange(of: index) { withAnimation(travel) { reading = CGFloat(index) } }
    }

    /// The words all follow this one number, so turning back in the middle needs no second animation.
    private var position: CGFloat { isHere ? reading : -0.8 }
    /// The words follow the finger at once, and go on by themselves when it lets go.
    private var held: Binding<CGFloat> {
      Binding { turning } set: { next in
        turning = next
        // The page has changed by now. A sum of both would first run on to the page after it.
        withAnimation(next == 0 ? travel : nil) { reading = CGFloat(index) + next }
      }
    }
    private var travel: Animation { reduceMotion ? .easeOut(duration: 0.12) : .linear(duration: 0.7) }

    private var signIn: some View {
      SignInView(app: app) {
        // The grains keep out of the form, which is everything below the picture.
        SceneSlot(pages.last!.scene).overlay(alignment: .bottom) {
          Color.clear.frame(height: 800).quietForScene().offset(y: 800).allowsHitTesting(false)
        }
        .overlay(alignment: .bottom) { Ground() }
      }
      // A bar blurs what scrolls behind it, so its words stay readable.
      .safeAreaBar(edge: .top, spacing: 0) {
        HStack {
          Button {
            (returning, signingIn, index) = (true, false, pages.count - 1)
          } label: {
            IconLabel.back(t("common.back"))
          }
          .buttonStyle(.glass).buttonBorderShape(.circle).controlSize(.large)
          Spacer()
          if let samples { Button(t("front.samples"), action: samples).buttonStyle(QuietButton()) }
        }
        .padding(.horizontal, TupaTokens.Space.lg)
      }
      .onAppear { isKnown = true }
    }

    /// Large text on a small phone needs more than one screen, so the page scrolls then.
    private var intro: some View {
      GeometryReader { area in
        ScrollView { page.frame(minHeight: area.size.height) }
          .scrollBounceBehavior(.basedOnSize)
          .scrollIndicators(.hidden)
          .scrollPosition($scroll)
          // The button is at the end of a long page, and the next one starts with its title.
          .onChange(of: index) {
            withAnimation(reduceMotion ? nil : TupaTokens.Motion.morph) { scroll.scrollTo(edge: .top) }
          }
      }
      .task {
        // The first drawing of the picture can hold up the screen. The words wait until it stands,
        // or they would jump in.
        if !isHere { try? await Task.sleep(for: .milliseconds(150)) }
        withAnimation(travel) { isHere = true }
      }
    }

    private var page: some View {
      let last = index == pages.count - 1
      return VStack(alignment: .leading, spacing: 0) {
        HStack {
          Text(verbatim: app).font(tupaFont(20, .bold, relativeTo: .title3))
          Spacer()
          // People who know Tupa from another device skip the rest.
          Button(t("front.signIn")) { signingIn = true }.buttonStyle(QuietButton())
            .opacity(last ? 0 : 1).accessibilityHidden(last)
        }
        // Down on the ground, where its lowest grains end.
        SceneSlot(pages.map(\.scene), index: $index, turning: held)
          // Large text scrolls anyway, and a smaller picture would be only a sliver.
          .frame(minHeight: typeSize.isAccessibilitySize ? 180 : 60).padding(.top, 8)
          .offset(y: 36)
          .overlay { examples }
        Ground().padding(.bottom, 24)
        VStack(alignment: .leading, spacing: 24) {
          // The tallest page sets the height, so the picture and the buttons stay in place. With very
          // large text that height would push the button off the screen, with nothing to show for it.
          ZStack(alignment: .topLeading) {
            ForEach(
              pages.indices.filter { !typeSize.isAccessibilitySize || $0 == index }, id: \.self
            ) { page in
              words(pages[page], at: CGFloat(page)).accessibilityHidden(page != index)
            }
          }
          .animation(travel, value: index)
          .contentShape(.rect)
          .gesture(turn)
          HStack(spacing: 7) {
            ForEach(pages.indices, id: \.self) { page in
              Capsule().fill(.ink.opacity(page == index ? 1 : 0.25))
                .frame(width: page == index ? 22 : 7, height: 7)
            }
          }
          .accessibilityHidden(true)
          VStack(spacing: 6) {
            HStack(spacing: 10) {
              if index > 0 {
                Button { index -= 1 } label: { IconLabel.back(t("common.back")) }
                  .buttonStyle(.glass).buttonBorderShape(.circle).controlSize(.extraLarge)
                  .transition(reduceMotion ? .opacity : .scale(scale: 0.6).combined(with: .opacity))
              }
              Button {
                if last { signingIn = true } else { index += 1 }
              } label: {
                ZStack {
                  HStack(spacing: 10) {
                    Text(t(last ? "front.connect" : "front.next"))
                    // It leans forward on the way to the next page.
                    TupaIconView(.down).frame(width: 20, height: 20).rotationEffect(.degrees(-90))
                      .modifier(Nudge(position: position, distance: reduceMotion ? 0 : 7))
                      .animation(travel, value: index)
                  }
                  // The words and the arrow leave together before the others come.
                  .id(last)
                  .transition(
                    .asymmetric(
                      insertion: .opacity.animation(
                        .easeOut(duration: reduceMotion ? 0.12 : 0.22).delay(0.1)),
                      removal: .opacity.animation(.easeOut(duration: 0.1))))
                }
                // Moves as one when the button makes room, or the same word would show twice.
                .geometryGroup()
              }
              .buttonStyle(PrimaryButton())
              // Two lines on the last page would push the picture up. With large text the page
              // scrolls, and nothing is cut off.
              .lineLimit(typeSize.isAccessibilitySize ? nil : 1)
            }
            // As tall as the back button, also before it is there, so nothing above it moves.
            .frame(minHeight: 58)
            // Only on the last page, where a server is asked for. Until then one button leads on.
            if let samples {
              Button(t("front.samples")) {
                // Whoever leaves the samples has seen these pages and wants to sign in.
                (signingIn, isKnown) = (false, true)
                samples()
              }
              .buttonStyle(QuietButton())
              .opacity(last ? 1 : 0).accessibilityHidden(!last)
            }
          }
          .multilineTextAlignment(.center)
          .frame(maxWidth: .infinity)
          .modifier(Entrance(position: isHere ? 0 : -0.8, page: 0, order: 2, calm: reduceMotion))
        }
        .quietForScene()
      }
      .padding(.horizontal, TupaTokens.Space.lg)
      .padding(.bottom, 8)
      .animation(reduceMotion ? .easeOut(duration: 0.12) : TupaTokens.Motion.morph, value: index)
      .sensoryFeedback(.selection, trigger: index)
    }

    private func words(_ page: Page, at place: CGFloat) -> some View {
      VStack(alignment: .leading, spacing: 12) {
        Headline(page.title)
          .modifier(Entrance(position: position, page: place, order: 0, lift: 24, calm: reduceMotion))
        Text(page.detail).font(tupaFont(18)).foregroundStyle(.muted)
          .modifier(Entrance(position: position, page: place, order: 1.4, calm: reduceMotion))
      }
      .fixedSize(horizontal: false, vertical: true)
      .minimumScaleFactor(0.8)
    }

    private var examples: some View {
      ZStack {
        ForEach(pages.indices, id: \.self) { page in
          if let example = pages[page].example {
            // Glass over the grains, which stay whole around it. It is part of the picture, so its text
            // does not grow: on a small phone it would be cut off.
            example.dynamicTypeSize(...DynamicTypeSize.large)
              .modifier(
                Entrance(
                  position: position, page: CGFloat(page), order: 1, lift: 30, calm: reduceMotion)
              )
              .simultaneousGesture(turn)
              .allowsHitTesting(page == index).accessibilityHidden(page != index)
          }
        }
      }
      .animation(travel, value: index)
      .frame(maxHeight: .infinity, alignment: .bottom)
    }

    /// The picture turns the page while a finger drags it. A swipe over the words does it at the end.
    private var turn: some Gesture {
      DragGesture(minimumDistance: 20).onEnded { value in
        let move = value.translation
        guard abs(move.width) > 40, abs(move.width) > abs(move.height) else { return }
        index = min(pages.count - 1, max(0, index + (move.width < 0 ? 1 : -1)))
      }
    }
  }

  /// A part of a page comes in as `position` nears `page`, and leaves again beyond it. Parts with a
  /// higher `order` come later and leave first. Nothing is left of the old page when the new one can
  /// be read.
  private struct Entrance: ViewModifier, Animatable {
    var position: CGFloat
    let page: CGFloat
    let order: CGFloat
    var lift: CGFloat = 16
    let calm: Bool
    nonisolated var animatableData: CGFloat {
      get { position }
      set { position = newValue }
    }
    func body(content: Content) -> some View {
      let away = min(1, abs(position - page) / (0.56 - order * 0.07))
      let hidden = away * away * (3 - 2 * away)
      content
        .blur(radius: calm || hidden == 1 ? 0 : 3.5 * hidden)
        .opacity(1 - hidden)
        .offset(y: calm ? 0 : lift * hidden)
    }
  }

  /// Leans to the right between two pages.
  private struct Nudge: ViewModifier, Animatable {
    var position: CGFloat
    let distance: CGFloat
    nonisolated var animatableData: CGFloat {
      get { position }
      set { position = newValue }
    }
    func body(content: Content) -> some View {
      content.offset(x: pow(sin(position * .pi), 2) * distance)
    }
  }
#endif
