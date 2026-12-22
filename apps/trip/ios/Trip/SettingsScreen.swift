import SwiftUI
import TupaAccount
import TupaRecords
import TupaTokens
import TupaUI

struct SettingsScreen: View {
  @Environment(Session.self) private var session
  @Environment(RecordStore.self) private var store
  @Environment(\.openURL) private var openURL
  @AppStorage("appearance") private var appearance = Appearance.system

  var body: some View {
    Form {
      Section {
        Text(t("settings.title")).font(tupaFont(34, .bold, relativeTo: .largeTitle)).tracking(-0.6)
          .accessibilityAddTraits(.isHeader)
      }
      .listRowBackground(Color.clear).listRowInsets(.horizontal, 0)
      Group {
        if session.isDemo {
          Section {
            VStack(alignment: .leading, spacing: 4) {
              Text(t("session.demo")).font(tupaFont(17, .semibold))
              Text(t("session.demoBody"))
                .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
            }
            Button(t("session.leaveDemo")) { session.close() }.buttonStyle(PrimaryButton())
              .listRowSeparator(.hidden, edges: .top)
          }
        } else {
          AccountSection()
        }
        Section(t("settings.general")) {
          Picker(t("settings.appearance"), selection: $appearance) {
            ForEach(Appearance.allCases, id: \.self) { Text(t("settings.\($0.rawValue)")).tag($0) }
          }
          // iOS keeps the language of each app in its own settings.
          Button {
            openURL(URL(string: UIApplication.openSettingsURLString)!)
          } label: {
            LabeledContent(t("settings.language")) {
              Text(formats.locale.localizedString(forIdentifier: t.language) ?? t.language)
            }
          }
        }
        if !session.isDemo {
          Section(t("settings.sync")) {
            VStack(alignment: .leading, spacing: 2) {
              Text(t("sync.\(store.state.rawValue)"))
              if store.pending > 0 {
                Text(t("sync.pending", ["count": store.pending]))
                  .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
              }
            }
            Button(t("sync.now")) { Task { await store.sync() } }
              .disabled(store.state == .syncing)
          }
        }
      }
      .listRowBackground(Color.recess)
    }
    .foregroundStyle(.ink)
    .scrollContentBackground(.hidden)
    .contentMargins(.top, 8, for: .scrollContent)
  }
}
