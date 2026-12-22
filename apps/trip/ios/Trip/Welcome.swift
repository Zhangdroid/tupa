import SwiftUI
import TupaAccount
import TupaScenes
import TupaTokens
import TupaUI

/// Three pages with one picture that changes shape between them.
struct Welcome: View {
  @Environment(Session.self) private var session
  @State private var index = 0
  @State private var signingIn = false
  /// The first showing has nothing to come back from.
  @State private var returning = false
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  private let pages = ["one", "two", "three"]
  private let scenes: [SceneName] = [.arch, .bridge, .mountain]

  var body: some View {
    ZStack {
      if signingIn {
        SignInView(app: "Trip") {
          // The grains keep out of the form, which is everything below the picture.
          SceneSlot(.tower).overlay(alignment: .bottom) {
            Color.clear.frame(height: 800).quietForScene().offset(y: 800)
              .allowsHitTesting(false)
          }
        }
          .overlay(alignment: .topLeading) {
            Button { (returning, signingIn) = (true, false) } label: { IconLabel.back(t("common.back")) }
              .buttonStyle(.glass).buttonBorderShape(.circle)
              .controlSize(.large).padding(.leading, 16)
          }
          .transition(.page(.deeper, reduceMotion: reduceMotion))
      } else {
        intro.transition(.page(returning ? .back : .beside, reduceMotion: reduceMotion))
      }
    }
    .animation(TupaTokens.Motion.morph, value: signingIn)
  }

  private var intro: some View {
    let last = index == pages.count - 1
    return VStack(alignment: .leading, spacing: 0) {
      // Down on the ground, where its lowest grains end.
      SceneSlot(scenes, index: $index).padding(.top, 24).offset(y: 36)
      Ground().padding(.bottom, 24)
      VStack(alignment: .leading, spacing: 24) {
        VStack(alignment: .leading, spacing: 12) {
          Text(t("intro.\(pages[index]).title"))
            .font(tupaFont(42, .bold, relativeTo: .largeTitle)).tracking(-0.8)
            .lineHeight(.multiple(factor: 1.1))
            .accessibilityAddTraits(.isHeader)
          Text(t("intro.\(pages[index]).body"))
            .font(tupaFont(18)).foregroundStyle(.muted)
            .lineLimit(2, reservesSpace: true).minimumScaleFactor(0.8)
        }
        .id(index)
        .transition(.opacity)
        HStack(spacing: 7) {
          ForEach(pages.indices, id: \.self) { page in
            Capsule().fill(.ink.opacity(page == index ? 1 : 0.25))
              .frame(width: page == index ? 22 : 7, height: 7)
          }
        }
        .accessibilityHidden(true)
        VStack(spacing: 6) {
          Button(t(last ? "front.start" : "front.next")) {
            if last { signingIn = true } else { index += 1 }
          }
          .buttonStyle(PrimaryButton())
          Button(t("front.samples")) { session.openSamples() }.buttonStyle(QuietButton())
        }
      }
      .quietForScene()
    }
    .padding(.horizontal, 24)
    .padding(.bottom, 8)
    .animation(TupaTokens.Motion.morph, value: index)
  }
}
