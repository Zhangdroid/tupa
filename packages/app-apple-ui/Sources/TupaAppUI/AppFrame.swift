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

  /// Quiet while all is well. Says so when changes are waiting or the records are samples.
  public struct SyncNote: View {
    let t: Messages
    @Environment(RecordStore.self) private var store
    @Environment(\.standsOnPhoto) private var onPhoto
    @Environment(\.colorScheme) private var scheme
    @Environment(\.multilineTextAlignment) private var align
    public init(_ messages: Messages) { t = messages }

    public var body: some View {
      if store.state != .synced, store.state != .syncing {
        Text(t("sync.\(store.state.rawValue)"))
          .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
          .frame(maxWidth: .infinity, alignment: align == .center ? .center : .leading)
          .environment(\.colorScheme, onPhoto ? .dark : scheme)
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
