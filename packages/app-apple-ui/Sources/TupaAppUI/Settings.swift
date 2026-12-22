#if os(iOS)
  import SwiftUI
  import TupaAccount
  import TupaMessages
  import TupaRecords
  import TupaTokens
  import TupaUI

  /// The settings of every app: the person, what this app adds, their preferences, sync and devices.
  /// Expects `follows` around the app and a `RecordStore` in the environment.
  public struct SettingsScreen<More: View>: View {
    let t: Messages
    let leaveSamples: (() -> Void)?
    let more: More

    /// `leaveSamples` is set while the app shows samples. `more` holds sections of this app alone.
    public init(
      messages: Messages, leaveSamples: (() -> Void)? = nil,
      @ViewBuilder more: () -> More = { EmptyView() }
    ) {
      (t, self.leaveSamples, self.more) = (messages, leaveSamples, more())
    }

    public var body: some View {
      Form {
        Section {
          Text(t("settings.title")).font(tupaFont(34, .bold, relativeTo: .largeTitle)).tracking(-0.6)
            .accessibilityAddTraits(.isHeader)
        }
        .listRowBackground(Color.clear).listRowInsets(.horizontal, 0)
        Group {
          if let leaveSamples {
            Section {
              VStack(alignment: .leading, spacing: 4) {
                Text(t("session.demo")).font(tupaFont(17, .semibold))
                Text(t("session.demoBody"))
                  .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
              }
              Button(t("session.leaveDemo"), action: leaveSamples).buttonStyle(PrimaryButton())
                .listRowSeparator(.hidden, edges: .top)
            }
          } else {
            AccountSection()
          }
          more
          PreferencesSection()
          if leaveSamples == nil {
            SyncSection(t: t)
            DevicesSection()
          }
        }
        .listRowBackground(Color.field)
      }
      .font(tupaFont(17))
      .foregroundStyle(.ink)
      .scrollContentBackground(.hidden)
      .contentMargins(.top, 8, for: .scrollContent)
      // The last words end above the shade of the dock.
      .contentMargins(.bottom, TupaTokens.Space.lg, for: .scrollContent)
    }
  }

  private struct SyncSection: View {
    let t: Messages
    @Environment(RecordStore.self) private var store
    var body: some View {
      Section(t("settings.sync")) {
        VStack(alignment: .leading, spacing: 2) {
          Text(t("sync.\(store.state.rawValue)"))
          if store.pending > 0 {
            Text(t("sync.pending", ["count": store.pending]))
              .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
          }
        }
        Button(t("sync.now")) { Task { await store.sync() } }.disabled(store.state == .syncing)
      }
    }
  }
#endif
