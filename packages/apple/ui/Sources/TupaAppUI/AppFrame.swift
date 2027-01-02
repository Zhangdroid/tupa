#if os(iOS)
  import SwiftUI
  import TupaAccount
  import TupaMessages
  import TupaRecords
  import TupaScenes
  import TupaTokens
  import TupaUI

  /// The frame around all screens of an app: page color, picture, photo, short messages, sign-in and
  /// the person's choices. It shows `screens` once there are records, and `welcome` until then.
  public struct AppFrame<Screens: View, Welcome: View>: View {
    let session: AppSession
    let language: String
    let screens: Screens
    let welcome: Welcome
    @State private var scenes: SceneHost
    @State private var photos = PhotoHost()
    @State private var toasts = Toasts()
    @Environment(\.scenePhase) private var phase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    /// `language` is that of the messages.
    public init(
      _ session: AppSession, language: String,
      @ViewBuilder screens: () -> Screens, @ViewBuilder welcome: () -> Welcome
    ) {
      (self.session, self.language) = (session, language)
      (self.screens, self.welcome) = (screens(), welcome())
      _scenes = State(initialValue: SceneHost(.arch))
    }

    public var body: some View {
      ZStack {
        Color.page.ignoresSafeArea()
        SceneBackdrop()
        if let store = session.store {
          screens.environment(store).transition(.opacity)
        } else {
          welcome.transition(.opacity)
        }
      }
      .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: session.store == nil)
      .fadesWhenLeft(session.store == nil)
      // Above the plus.
      .overlay(alignment: .bottom) { ToastView().padding(.bottom, 88) }
      .font(tupaFont(17))
      .foregroundStyle(.ink)
      .tint(.ink)
      .environment(session)
      .environment(session.assistant)
      .environment(scenes)
      .environment(photos)
      .environment(toasts)
      .follows(session.account, session.preferences, language: language)
      .onChange(of: phase, initial: true) {
        if phase == .active {
          session.resume()
          photos.retry()
        } else {
          session.pause()
        }
      }
      .onChange(of: session.account.user, initial: true) { session.follow() }
    }
  }

  /// The assistant and the person at the top right of every screen. The person opens the settings. `more` holds a
  /// `SettingsCard` for each thing of this app alone.
  public struct SettingsButton<More: View>: View {
    let t: Messages
    let house: AnyView?
    let more: More
    let onSaved: @MainActor () -> Void
    @State private var isOpen = false
    @Environment(AppSession.self) private var session

    /// `house` is that of `SettingsSheet`. `onSaved` runs after the assistant changed something, for
    /// an app that shows more than its own records.
    public init(
      _ messages: Messages, house: AnyView? = nil, onSaved: @escaping @MainActor () -> Void = {},
      @ViewBuilder more: () -> More = { EmptyView() }
    ) {
      (t, self.house, self.more, self.onSaved) = (messages, house, more(), onSaved)
    }

    public var body: some View {
      HStack(spacing: 8) {
        AssistantButton(t) {
          onSaved()
          Task { await session.store?.sync() }
        }
        AccountAvatarButton(t("settings.title")) { isOpen = true }
          .sheet(isPresented: $isOpen) {
            SettingsSheet(
              t, leaveSamples: session.isDemo ? { session.close() } : nil, house: house
            ) { more }
          }
      }
    }
  }

  /// A short read stays silent. Leaving the page cancels the delay.
  public struct LoadingNote: View {
    let message: String
    @State private var visible = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    public init(_ message: String) { self.message = message }

    public var body: some View {
      Text(message)
        .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
        .opacity(visible ? 1 : 0).accessibilityHidden(!visible)
        .task {
          do { try await Task.sleep(for: .milliseconds(800)) } catch { return }
          withAnimation(reduceMotion ? nil : TupaTokens.Motion.morph) { visible = true }
        }
    }
  }

  /// Keep the explanation and the button in place during a manual retry.
  public struct LoadFailure: View {
    let title: String
    let detail: String
    let action: String
    let loading: String
    let retry: @MainActor () async -> Void
    @State private var busy = false

    public init(
      _ title: String, detail: String, action: String, loading: String,
      retry: @escaping @MainActor () async -> Void
    ) {
      self.title = title
      self.detail = detail
      self.action = action
      self.loading = loading
      self.retry = retry
    }

    public var body: some View {
      EmptyNote(title, detail: detail, action: busy ? loading : action) {
        guard !busy else { return }
        busy = true
        Task {
          await retry()
          busy = false
        }
      }
      .disabled(busy)
    }
  }

  /// Settings and the record list use the same command and result.
  struct SyncAction: View {
    let t: Messages
    @Binding var tried: Bool
    var onSynced: () -> Void = {}
    @Environment(RecordStore.self) private var store
    @State private var busy = false

    var body: some View {
      let retry = store.display.offersRetry
      let command = t(retry ? "sync.retry" : "sync.now")
      Button {
        guard !busy else { return }
        busy = true
        Task {
          await store.sync()
          if store.state == .synced { onSynced() }
          tried = retry && store.display.offersRetry
          busy = false
        }
      } label: {
        Text(command).opacity(busy ? 0 : 1)
          .overlay { if busy { ProgressView() } }
      }
      .accessibilityLabel(busy ? t("sync.syncing") : command)
      .buttonStyle(SoftButton()).disabled(busy || !store.display.allowsSync)
    }
  }

  extension RecordStore {
    func syncMessage(_ t: Messages, tried: Bool) -> String {
      if tried && display.offersRetry { return t("sync.stillOffline") }
      return t("sync.\(blockedBy?.rawValue ?? state.rawValue)")
    }
  }

  public struct SyncNote: View {
    let t: Messages
    let empty: Bool
    @Environment(RecordStore.self) private var store
    @Environment(\.standsOnPhoto) private var onPhoto
    @Environment(\.colorScheme) private var scheme
    @Environment(\.multilineTextAlignment) private var align
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var tried = false

    let onSynced: () -> Void

    public init(_ messages: Messages, empty: Bool = false, onSynced: @escaping () -> Void = {}) {
      self.onSynced = onSynced
      t = messages
      self.empty = empty
    }

    public var body: some View {
      let display = store.display
      if display.waiting && empty {
        LoadingNote(t("sync.syncing"))
      } else if display.showsNotice {
        VStack(alignment: align == .center ? .center : .leading, spacing: 8) {
          Text(store.syncMessage(t, tried: tried))
            .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
          if display.offersRetry { SyncAction(t: t, tried: $tried, onSynced: onSynced) }
        }
        .frame(maxWidth: .infinity, alignment: align == .center ? .center : .leading)
        .environment(\.colorScheme, onPhoto ? .dark : scheme)
        .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: tried)
        .onDisappear { tried = false }
        .onChange(of: store.state) { tried = false }
      }
    }
  }

  extension FormLabels {
    /// The shared texts of every form.
    public init(_ t: Messages) {
      self.init(
        cancel: t("common.cancel"), save: t("common.save"), delete: t("common.delete"),
        failed: t("common.saveFailed"))
    }
  }
#endif
