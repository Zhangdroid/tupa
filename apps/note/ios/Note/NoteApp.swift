import NoteCore
import SwiftUI
import TupaAppUI
import TupaMessages
import TupaScenes

@main struct NoteApp: App {
  @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
  @State private var session = AppSession(
    AppInfo(id: "app.note", directory: noteType, personal: personal) {
      try $0.addSamples(language: t.language)
    })

  var body: some Scene {
    WindowGroup {
      AppFrame(session, language: t.language) {
        Screens()
      } welcome: {
        Onboarding(
          app: t("home.title"),
          pages: [
            .init(t("intro.one.title"), detail: t("intro.one.body"), scene: .arch),
            .init(t("intro.two.title"), detail: t("intro.two.body"), scene: .coast),
          ],
          home: .tower, messages: t, samples: session.openSamples)
      }
    }
  }
}

/// Days, times and names in the language that iOS chose for this app. It restarts the app when the person
/// changes it. The texts are part of the app, so a failure is a mistake in the build.
let words = try! Formats(language: Bundle.main.preferredLocalizations.first ?? "en")
  .following(.autoupdatingCurrent)
let t: Messages = words.t
