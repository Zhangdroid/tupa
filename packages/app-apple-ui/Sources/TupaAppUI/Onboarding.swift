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
      /// `title` has its main words between asterisks.
      public init(_ title: String, detail: String, scene: SceneName) {
        (self.title, self.detail, self.scene) = (title, detail, scene)
      }
    }

    let app: String
    let pages: [Page]
    let t: Messages
    let samples: (() -> Void)?
    /// Someone who has seen the pages and signs out only wants to sign in again.
    @AppStorage("tupa.onboarded") private var isKnown = false
    @State private var index = 0
    @State private var signingIn: Bool?
    /// The first showing has nothing to come back from.
    @State private var returning = false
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
    }

    private var signIn: some View {
      SignInView(app: app) {
        // The grains keep out of the form, which is everything below the picture.
        SceneSlot(pages.last!.scene).overlay(alignment: .bottom) {
          Color.clear.frame(height: 800).quietForScene().offset(y: 800).allowsHitTesting(false)
        }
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
        SceneSlot(pages.map(\.scene), index: $index).frame(minHeight: 60).padding(.top, 8)
          .offset(y: 36)
        Ground().padding(.bottom, 24)
        VStack(alignment: .leading, spacing: 24) {
          // The tallest page sets the height, so the picture and the buttons stay in place.
          ZStack(alignment: .topLeading) {
            ForEach(pages.indices, id: \.self) { page in
              words(pages[page])
                .opacity(page == index ? 1 : 0)
                // The old words are gone before the new ones can be read, so they never overlap.
                .animation(
                  reduceMotion
                    ? .easeOut(duration: 0.12)
                    : page == index ? .easeOut(duration: 0.3).delay(0.1) : .easeOut(duration: 0.14),
                  value: index
                )
                .accessibilityHidden(page != index)
            }
          }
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
            Button(t(last ? "front.connect" : "front.next")) {
              if last { signingIn = true } else { index += 1 }
            }
            .buttonStyle(PrimaryButton())
            // Two lines on the last page would push the picture up. With large text the page
            // scrolls, and nothing is cut off.
            .lineLimit(typeSize.isAccessibilitySize ? nil : 1)
            if let samples {
              Button(t("front.samples"), action: samples).buttonStyle(QuietButton())
            }
          }
          .multilineTextAlignment(.center)
          .frame(maxWidth: .infinity)
        }
        .quietForScene()
      }
      .padding(.horizontal, TupaTokens.Space.lg)
      .padding(.bottom, 8)
      .animation(reduceMotion ? .easeOut(duration: 0.12) : TupaTokens.Motion.morph, value: index)
      .sensoryFeedback(.selection, trigger: index)
    }

    private func words(_ page: Page) -> some View {
      VStack(alignment: .leading, spacing: 12) {
        Headline(page.title)
        Text(page.detail).font(tupaFont(18)).foregroundStyle(.muted)
      }
      .fixedSize(horizontal: false, vertical: true)
      .minimumScaleFactor(0.8)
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
#endif
