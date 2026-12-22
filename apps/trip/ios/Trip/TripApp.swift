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
  @AppStorage("appearance") private var appearance = Appearance.system
  @Environment(\.scenePhase) private var phase

  var body: some Scene {
    WindowGroup {
      RootView()
        .font(tupaFont(17))
        .foregroundStyle(.ink)
        .tint(.ink)
        .environment(session)
        .environment(session.account)
        .environment(router)
        .environment(scenes)
        .environment(photos)
        .environment(toasts)
        .preferredColorScheme(appearance.scheme)
        .onChange(of: phase, initial: true) {
          if phase == .active {
            session.account.refresh()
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

enum Appearance: String, CaseIterable {
  case system, light, dark
  var scheme: ColorScheme? {
    switch self {
    case .system: nil
    case .light: .light
    case .dark: .dark
    }
  }
}

/// The language that iOS chose for this app. It restarts the app when the person changes it.
let formats: Formats = {
  // The texts are part of the app, so a failure is a mistake in the build.
  try! Formats(language: Bundle.main.preferredLocalizations.first ?? "en")
}()
var t: Messages { formats.t }
/// An example in an empty field. The color of the system is too faint to read.
func hint(_ key: String) -> Text { Text(t(key)).foregroundStyle(Color.muted) }

struct RootView: View {
  @Environment(Session.self) private var session
  @Environment(Router.self) private var router
  @Environment(PhotoHost.self) private var photos
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    ZStack {
      Color.page.ignoresSafeArea()
      PhotoBackdrop()
      SceneBackdrop(
        // A photo or the grain picture, never both.
        leaving: photos.isCovered
          || session.store != nil && router.open == nil && router.page == .settings)
      if let store = session.store {
        Screens().environment(store).transition(.opacity)
      } else {
        Welcome().transition(.opacity)
      }
    }
    .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: session.store == nil)
    .overlay(alignment: .bottom) { ToastView().padding(.bottom, 88) }
    .environment(\.standsOnPhoto, photos.isCovered)
    .onChange(of: session.store == nil) { router.reset() }
  }
}
