#if os(iOS)
  import SwiftUI
  import TupaAccount
  import TupaMessages
  import TupaRecords
  import TupaTokens
  import TupaUI

  /// The settings of every app: the person, what this app adds, their preferences, sync and devices.
  /// Expects `follows` around the app and a `RecordStore` in the environment. With an `AppSession`
  /// there too, as `AppFrame` has, people can save a copy of their data.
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
            DataSection(t: t)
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

  /// A copy of everything, and the way to erase it.
  private struct DataSection: View {
    let t: Messages
    @Environment(AppSession.self) private var session: AppSession?
    @State private var copy: URL?
    @State private var saving = false
    @State private var preparing = false
    @State private var failed = false

    var body: some View {
      Section {
        if let session {
          Button { prepare(session) } label: {
            HStack {
              Text(t(preparing ? "data.preparing" : "data.save"))
              Spacer()
              if preparing { ProgressView() }
            }
          }
          .disabled(preparing)
          .fileMover(isPresented: $saving, file: copy) { result in
            if case .failure = result { failed = true }
            discard()
          } onCancellation: {
            discard()
          }
        }
        DeleteAccountButton()
      } header: {
        Text(t("data.title"))
      } footer: {
        if session != nil {
          Text(t(failed ? "data.failed" : "data.hint")).foregroundStyle(failed ? .danger : .muted)
        }
      }
    }

    private func prepare(_ session: AppSession) {
      (preparing, failed) = (true, false)
      Task {
        do {
          copy = try await session.saveCopy()
          saving = true
        } catch { failed = true }
        preparing = false
      }
    }
    /// The copy is not encrypted, so none stays behind.
    private func discard() {
      if let copy { try? FileManager.default.removeItem(at: copy.deletingLastPathComponent()) }
      copy = nil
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
