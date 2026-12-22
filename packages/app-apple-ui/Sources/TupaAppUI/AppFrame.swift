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

    /// `language` is that of the messages. `palette` colors the pictures of this app.
    public init(
      _ session: AppSession, language: String, palette: ScenePalette = .forest,
      @ViewBuilder screens: () -> Screens, @ViewBuilder welcome: () -> Welcome
    ) {
      (self.session, self.language) = (session, language)
      (self.screens, self.welcome) = (screens(), welcome())
      _scenes = State(initialValue: SceneHost(.arch, palette: palette))
    }

    public var body: some View {
      ZStack {
        Color.page.ignoresSafeArea()
        PhotoBackdrop()
        // A photo or the grain picture, never both.
        SceneBackdrop(leaving: photos.isCovered)
        if let store = session.store {
          screens.environment(store).transition(.opacity)
        } else {
          welcome.transition(.opacity)
        }
      }
      .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: session.store == nil)
      // Above the plus.
      .overlay(alignment: .bottom) { ToastView().padding(.bottom, 88) }
      .environment(\.standsOnPhoto, photos.isCovered)
      .font(tupaFont(17))
      .foregroundStyle(.ink)
      .tint(.ink)
      .environment(session)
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

  /// The person at the top right of every screen. It opens the settings. `more` holds sections of
  /// this app alone.
  public struct SettingsButton<More: View>: View {
    let t: Messages
    let more: More
    @State private var isOpen = false
    @Environment(AppSession.self) private var session

    public init(_ messages: Messages, @ViewBuilder more: () -> More = { EmptyView() }) {
      (t, self.more) = (messages, more())
    }

    public var body: some View {
      AccountAvatarButton(t("settings.title")) { isOpen = true }
        .sheet(isPresented: $isOpen) {
          NavigationStack {
            SettingsScreen(
              messages: t, leaveSamples: session.isDemo ? { session.close() } : nil
            ) { more }
            .toolbar {
              ToolbarItem(placement: .cancellationAction) {
                Button { isOpen = false } label: { IconLabel(t("common.close"), .close, size: 26) }
              }
            }
          }
          .font(tupaFont(17)).foregroundStyle(.ink).tint(.ink)
          .presentationBackground(.page)
          .presentationCornerRadius(TupaTokens.Radius.sheet)
        }
    }
  }

  /// Quiet while all is well. Says so when changes are waiting or the records are samples.
  public struct SyncNote: View {
    let t: Messages
    @Environment(RecordStore.self) private var store
    @Environment(\.standsOnPhoto) private var onPhoto
    @Environment(\.colorScheme) private var scheme
    public init(_ messages: Messages) { t = messages }

    public var body: some View {
      if store.state != .synced, store.state != .syncing {
        Text(t("sync.\(store.state.rawValue)"))
          .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
          .frame(maxWidth: .infinity, alignment: .leading)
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
