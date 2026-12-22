import SwiftUI
import TripCore
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI

/// What the first Trip of the App Store left on this iPhone. Nothing here changes its file.
struct Earlier {
  let library: EarlierLibrary?
  /// The file is there and could not be opened.
  let failed: Bool

  init(folder: URL = .applicationSupportDirectory) {
    do { (library, failed) = (try EarlierLibrary.read(in: folder), false) } catch {
      (library, failed) = (nil, true)
    }
  }
  var isHere: Bool { failed || library.map { !$0.trips.isEmpty || $0.unreadable > 0 } ?? false }

  /// Before the first sync, trips that another iPhone brought over would come twice.
  @MainActor func waiting(in store: RecordStore) -> Int {
    guard store.state == .synced, let library else { return 0 }
    return store.missing(from: library).count
  }
  /// There is something to say about them on the first screen.
  @MainActor func speaks(in store: RecordStore) -> Bool {
    store.state == .synced && (waiting(in: store) > 0 || problem != nil)
  }
  var problem: String? {
    if failed { return t("earlier.failed") }
    guard let count = library?.unreadable, count > 0 else { return nil }
    return t("earlier.unreadable", ["count": count])
  }
}

/// Offers the earlier trips above the others. Whoever says no finds them in the settings.
struct EarlierCard: View {
  @Environment(Session.self) private var session
  @Environment(RecordStore.self) private var store
  @AppStorage("earlier.hidden") private var hidden = false

  var body: some View {
    let count = session.earlier.waiting(in: store)
    let problem = session.earlier.problem
    if !hidden, session.earlier.speaks(in: store) {
      VStack(alignment: .leading, spacing: 8) {
        if count > 0 {
          Text(t("earlier.title", ["count": count]))
            .font(tupaFont(20, .semibold, relativeTo: .title3))
            .accessibilityAddTraits(.isHeader)
          Text(t("earlier.body")).foregroundStyle(.muted)
        }
        if let problem { Text(problem).foregroundStyle(.muted) }
        VStack(spacing: 6) {
          if count > 0 { BringButton().buttonStyle(PrimaryButton()) }
          Button(t(count > 0 ? "earlier.later" : "common.close")) { hidden = true }
            .buttonStyle(QuietButton())
        }
        .frame(maxWidth: .infinity).padding(.top, 8)
      }
      .fixedSize(horizontal: false, vertical: true)
      .padding(20).pageCard()
      .quietForScene()
      .transition(.opacity)
    }
  }
}

struct EarlierSection: View {
  @Environment(Session.self) private var session
  @Environment(RecordStore.self) private var store

  var body: some View {
    let count = session.earlier.waiting(in: store)
    let problem = session.earlier.problem
    if count > 0 || problem != nil {
      SettingsCard(t("earlier.section")) {
        if count > 0 {
          Text(t("earlier.title", ["count": count]))
          BringButton()
        }
        if let problem { Text(problem).foregroundStyle(.muted) }
      }
    }
  }
}

private struct BringButton: View {
  @Environment(Session.self) private var session
  @Environment(RecordStore.self) private var store
  @Environment(Toasts.self) private var toasts
  @Environment(Router.self) private var router
  @State private var busy = false

  var body: some View {
    Button(t("earlier.bring")) {
      // The trips and the message appear on the first screen.
      router.showsSettings = false
      guard let library = session.earlier.library else { return }
      busy = true
      Task {
        do {
          let count = try await store.bring(library)
          toasts.show(t("earlier.done", ["count": count]))
        } catch {
          toasts.show(t("common.saveFailed"))
        }
        busy = false
      }
    }
    .disabled(busy)
  }
}
