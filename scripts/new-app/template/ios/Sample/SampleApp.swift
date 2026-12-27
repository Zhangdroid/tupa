import SampleCore
import SwiftUI
import TupaAppUI
import TupaMessages

@main struct SampleApp: App {
  @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
  @State private var session = AppSession(
    AppInfo(id: "app.sample", directory: directory, types: try? recordTypes()) {
      try $0.addSamples(language: t.language)
    })

  var body: some Scene {
    WindowGroup {
      AppFrame(session, language: t.language) {
        HomeScreen()
      } welcome: {
        Onboarding(
          app: t("home.title"),
          pages: [
            .init(t("intro.one.title"), detail: t("intro.one.body"), scene: .arch),
            .init(t("intro.two.title"), detail: t("intro.two.body"), scene: .coast),
          ],
          home: .tower, messages: t, samples: session.openSamples)
      }
      #if TUPA_MEASURE
        // Add the page that holds the most.
        .measured([MeasuredPage("home") { session.openSamples() }])
      #endif
    }
  }
}

/// The texts in the language that iOS chose for this app. It restarts the app when the person
/// changes it. They are part of the app, so a failure is a mistake in the build.
let t: Messages = try! messages(language: Bundle.main.preferredLocalizations.first ?? "en")
