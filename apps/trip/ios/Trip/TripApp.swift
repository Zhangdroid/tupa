import SwiftUI
import TripCore
import TupaAccount
import TupaAppUI
import TupaTokens
import TupaUI

@main struct TripApp: App {
  @State private var session = Session()
  @State private var router = Router()
  @State private var scenes = SceneHost(.arch, palette: .dusk)
  @State private var photos = PhotoHost()
  @State private var toasts = Toasts()
  @Environment(\.scenePhase) private var phase

  var body: some Scene {
    WindowGroup {
      RootView()
        .font(tupaFont(17))
        .foregroundStyle(.ink)
        .tint(.ink)
        .environment(session)
        .environment(router)
        .environment(scenes)
        .environment(photos)
        .environment(toasts)
        .follows(session.account, preferences, language: t.language)
        .onChange(of: phase, initial: true) {
          if phase == .active {
            session.store?.resume()
            photos.retry()
          } else {
            session.store?.pause()
          }
        }
        .onChange(of: session.account.user, initial: true) { session.follow() }
    }
  }
}

/// What the person chose for all of their apps.
let preferences = Preferences()

@Observable private final class Wording {
  /// The language that iOS chose for this app. It restarts the app when the person changes it.
  /// The texts are part of the app, so a failure is a mistake in the build.
  var formats = try! Formats(language: Bundle.main.preferredLocalizations.first ?? "en")
}
private let wording = Wording()
/// Every view that writes a time with it follows a change of the clock.
var formats: Formats { wording.formats }
var t: Messages { formats.t }
/// An example in an empty field. The color of the system is too faint to read.
func hint(_ key: String) -> Text { Text(t(key)).foregroundStyle(Color.muted) }

struct RootView: View {
  @Environment(Session.self) private var session
  @Environment(Router.self) private var router
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.colorScheme) private var scheme
  /// Has the region and the choices of the person.
  @Environment(\.locale) private var locale

  var body: some View {
    ZStack {
      Color.page.ignoresSafeArea()
      SceneBackdrop()
      if let store = session.store {
        Screens().environment(store).transition(.opacity)
      } else {
        Onboarding(
          app: "Trip",
          pages: [
            // People who update look for their trips first.
            session.earlier.isHere
              ? .init(t("intro.earlier.title"), detail: t("intro.earlier.body"), scene: .arch)
              : .init(t("intro.one.title"), detail: t("intro.one.body"), scene: .arch),
            .init(t("intro.two.title"), detail: t("intro.two.body"), scene: .bridge),
            .init(
              t("intro.three.title"), detail: t("intro.three.body"), scene: .mountain,
              example: AnyView(DinnerExample())),
          ],
          home: .tower, messages: t, samples: session.openSamples
        )
        .transition(.opacity)
      }
    }
    .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: session.store == nil)
    .fadesWhenLeft(session.store == nil)
    .overlay(alignment: .bottom) {
      // Inside a trip it lies on the photo, like everything there.
      ToastView().padding(.bottom, 88)
        .environment(\.colorScheme, router.open == nil ? scheme : .dark)
        .environment(\.standsOnPhoto, router.open != nil)
    }
    .onChange(of: session.store == nil) { router.reset() }
    .onChange(of: locale, initial: true) { wording.formats = formats.following(locale) }
  }
}
