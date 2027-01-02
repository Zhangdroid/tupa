#if os(iOS)
  import SwiftUI
  import TupaAccount
  import TupaMessages
  import TupaRecords
  import TupaTokens
  import TupaUI
  import TupaUnderstanding

  /// The settings of every app, in a sheet: the person, what this app adds, their preferences, sync,
  /// data and devices. Expects `follows` around the app and a `RecordStore` in the environment.
  public struct SettingsSheet<More: View>: View {
    let t: Messages
    let leaveSamples: (() -> Void)?
    let understanding: Understanding?
    let house: AnyView?
    let more: More

    /// `leaveSamples` is set while the app shows samples. `more` holds a `SettingsCard` for each thing
    /// of this app alone. An app that reads sentences passes its `understanding`, so that people know
    /// who reads them. The main app shows the person, devices and people in its own `house`, in place of
    /// the rows here.
    public init(
      _ messages: Messages, leaveSamples: (() -> Void)? = nil,
      understanding: Understanding? = nil, house: AnyView? = nil,
      @ViewBuilder more: () -> More = { EmptyView() }
    ) {
      (t, self.leaveSamples, self.more) = (messages, leaveSamples, more())
      (self.understanding, self.house) = (understanding, house)
    }

    public var body: some View {
      ScrollView {
        CardStack {
          if let leaveSamples {
            SettingsCard(t("session.demo"), detail: t("session.demoBody")) {
              Button(t("session.leaveDemo")) {
                Task {
                  await closeSheets()
                  leaveSamples()
                }
              }
              .buttonStyle(PrimaryButton())
            }
          } else if let house {
            house
          } else {
            AccountSection()
          }
          more
          AssistantCard(t: t)
          PreferencesSection()
          if let reader = understanding?.reader {
            SettingsCard(t("settings.reads.title"), detail: readBy(reader)) { EmptyView() }
          }
          if leaveSamples == nil {
            SyncSection(t: t)
            // What people need once in a while takes one line each. Signing out is always in view.
            VStack(alignment: .leading, spacing: 4) {
              DataSection(t: t)
              if house == nil {
                DevicesSection()
                PeopleSection()
              }
              SignOutButton().padding(.top, 10)
            }
            .card()
          }
          // Apple asks for it inside the app, also before someone signs in.
          Link(destination: URL(string: "https://tupa.one/privacy")!) {
            Text(t("settings.privacy")).font(tupaFont(14, relativeTo: .footnote))
              .frame(maxWidth: .infinity, minHeight: 44).contentShape(.rect)
          }
          .foregroundStyle(.muted)
        }
        .padding(.horizontal, 14).padding(.top, 12).padding(.bottom, TupaTokens.Space.lg)
        .frame(maxWidth: 640).frame(maxWidth: .infinity)
      }
      .scrolls(
        below: SheetTitle(t("settings.title"), close: t("common.close"))
      )
      .font(tupaFont(17)).foregroundStyle(.ink).tint(.ink)
      .glassSheet()
    }

    private func readBy(_ reader: Understanding.Reader) -> String {
      switch reader {
      case .device: t("settings.reads.device")
      case .person(let host?), .server(let host?): t("settings.reads.host", ["host": host])
      case .person(nil), .server(nil): t("settings.reads.server")
      }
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
        VStack(alignment: .leading, spacing: 4) {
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
    @Environment(AccountStore.self) private var account
    @State private var copy: URL?
    @State private var saving = false
    @State private var preparing = false
    @State private var failed = false

    var body: some View {
      Fold(Text(t("data.title")), summary: Text(t("data.summary")), icon: .parcel) {
        SettingRow(
          Text(t("data.copy")), detail: Text(t(failed ? "data.failed" : "data.hint")),
          isProblem: failed
        ) {
          Button(action: prepare) {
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
        .besideIcon()
        DeleteAccountRow().besideIcon()
      }
    }

    private func prepare() {
      (preparing, failed) = (true, false)
      Task {
        do {
          copy = try await account.saveCopy()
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
    @State private var tried = false
    private var detail: Text? {
      guard store.pending > 0 else { return nil }
      let count = t("sync.pending", ["count": store.pending])
      guard let last = store.lastSync else { return Text(count) }
      let when = t("sync.last", ["when": last.formatted()])
      return Text(verbatim: "\(count)\n\(when)")
    }
    let t: Messages
    @Environment(RecordStore.self) private var store
    var body: some View {
      ServerSection(lit: store.state == .synced && store.pending == 0) {
        SettingRow(
          Text(store.syncMessage(t, tried: tried)),
          detail: detail
        ) {
          if store.display.allowsSync || store.state == .syncing {
            SyncAction(t: t, tried: $tried)
          }
        }
      }
      .onChange(of: store.state) { tried = false }
      .contentTransition(.opacity)
      .animation(TupaTokens.Motion.morph, value: store.state)
      .card()
    }
  }
#endif
