#if os(iOS)
  import SwiftUI
  import TupaAccount
  import TupaMessages
  import TupaRecords
  import TupaTokens
  import TupaUI

  /// The settings of every app, in a sheet: the person, what this app adds, their preferences, sync,
  /// data and devices. Expects `follows` around the app and a `RecordStore` in the environment. With
  /// an `AppSession` there too, as `AppFrame` has, people can save a copy of their data.
  public struct SettingsSheet<More: View>: View {
    let t: Messages
    let leaveSamples: (() -> Void)?
    let more: More

    /// `leaveSamples` is set while the app shows samples. `more` holds a `SettingsCard` for each thing
    /// of this app alone.
    public init(
      _ messages: Messages, leaveSamples: (() -> Void)? = nil,
      @ViewBuilder more: () -> More = { EmptyView() }
    ) {
      (t, self.leaveSamples, self.more) = (messages, leaveSamples, more())
    }

    public var body: some View {
      ScrollView {
        CardStack {
          if let leaveSamples {
            SettingsCard(t("session.demo"), detail: t("session.demoBody")) {
              Button(t("session.leaveDemo"), action: leaveSamples).buttonStyle(PrimaryButton())
            }
          } else {
            AccountSection()
          }
          more
          PreferencesSection()
          if leaveSamples == nil {
            SyncSection(t: t)
            // What people need once in a while takes one line each. Signing out is always in view.
            VStack(alignment: .leading, spacing: 2) {
              DataSection(t: t)
              DevicesSection()
              SignOutButton().padding(.top, 10)
            }
            .card()
          }
        }
        .padding(.horizontal, 14).padding(.top, 4).padding(.bottom, TupaTokens.Space.lg)
        .frame(maxWidth: 640).frame(maxWidth: .infinity)
      }
      .safeAreaBar(edge: .top, spacing: 0) {
        SheetTitle(t("settings.title"), close: t("common.close"))
      }
      .font(tupaFont(17)).foregroundStyle(.ink).tint(.ink)
      .glassSheet()
    }
  }

  /// One card in the settings.
  public struct SettingsCard<Content: View>: View {
    let title: String
    let detail: String?
    let content: Content
    public init(_ title: String, detail: String? = nil, @ViewBuilder content: () -> Content) {
      (self.title, self.detail, self.content) = (title, detail, content())
    }
    public var body: some View {
      VStack(alignment: .leading, spacing: 12) {
        VStack(alignment: .leading, spacing: 2) {
          Text(title).font(tupaFont(20, .bold, relativeTo: .title3)).accessibilityAddTraits(.isHeader)
          if let detail {
            Text(detail).font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
          }
        }
        .fixedSize(horizontal: false, vertical: true)
        content
      }
      .card()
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
      Fold(Text(t("data.title")), summary: Text(t("data.summary")), icon: .parcel) {
        if let session {
          SettingRow(
            Text(t("data.copy")), detail: Text(t(failed ? "data.failed" : "data.hint")),
            isProblem: failed
          ) {
            Button { prepare(session) } label: {
              // The words keep their width, so the button does not change its size.
              Text(t("data.save")).opacity(preparing ? 0 : 1)
                .overlay { if preparing { ProgressView() } }
            }
            .buttonStyle(SoftButton())
            .disabled(preparing)
            .accessibilityLabel(preparing ? t("data.preparing") : t("data.save"))
          }
          .fileMover(isPresented: $saving, file: copy) { result in
            if case .failure = result { failed = true }
            discard()
          } onCancellation: {
            discard()
          }
        }
        DeleteAccountRow()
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
      SettingRow(
        Text(t("sync.\(store.state.rawValue)")),
        detail: store.pending > 0 ? Text(t("sync.pending", ["count": store.pending])) : nil,
        // The house is lit while everything has arrived there.
        icon: .server, lit: store.state == .synced && store.pending == 0
      ) {
        Button(t("sync.now")) { Task { await store.sync() } }
          .buttonStyle(SoftButton()).disabled(store.state == .syncing)
      }
      .contentTransition(.opacity)
      .animation(TupaTokens.Motion.morph, value: store.state)
      .card()
    }
  }
#endif
