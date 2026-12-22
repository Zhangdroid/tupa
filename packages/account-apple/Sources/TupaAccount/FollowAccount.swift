#if os(iOS)
  import SwiftUI

  extension View {
    /// Put it around the whole app. It shares the sign-in and the person's choices with every
    /// screen, applies their colors, clock and calendar, and keeps them the same on all devices.
    /// `language` is that of the app, such as `zh-Hans`.
    public func follows(_ account: AccountStore, _ preferences: Preferences, language: String)
      -> some View
    {
      modifier(FollowAccount(account: account, preferences: preferences, language: language))
    }
  }

  private struct FollowAccount: ViewModifier {
    let account: AccountStore
    let preferences: Preferences
    let language: String
    @Environment(\.scenePhase) private var phase

    private struct Occasion: Equatable {
      let person: String?
      let isActive: Bool
    }
    private var person: String? {
      guard let user = account.user, let server = account.server else { return nil }
      return server.origin + "/" + user.id
    }
    private var style: UIUserInterfaceStyle {
      switch preferences[.colors] {
      case "light": .light
      case "dark": .dark
      default: .unspecified
      }
    }

    func body(content: Content) -> some View {
      content
        .environment(account)
        .environment(preferences)
        .environment(\.locale, preferences.locale(language: language))
        .background { WindowStyle(style: style).accessibilityHidden(true) }
        .onChange(of: phase, initial: true) { if phase == .active { account.refresh() } }
        .task(id: Occasion(person: person, isActive: phase == .active)) {
          guard phase == .active, person != nil else { return }
          try? await account.refreshProfile()
          // Another device may change them while this app is open. It also tries again after a time
          // without a connection.
          while !Task.isCancelled {
            await sync()
            try? await Task.sleep(for: .seconds(60))
          }
        }
        .onChange(of: preferences.isWaiting) {
          if preferences.isWaiting { Task { await sync() } }
        }
    }

    private func sync() async {
      guard let person else { return }
      repeat {
        do {
          try await preferences.sync(as: person) { path, method, body in
            guard person == self.person else { throw AccountError.accountChanged }
            return try await account.data(path, method: method, body: body)
          }
        } catch { return }  // The choice waits here for the next occasion.
      } while preferences.isWaiting && !Task.isCancelled
    }
  }

  /// Gives the whole window the chosen colors. An open sheet keeps the first choice that
  /// `preferredColorScheme` brings, and does not go back to those of the system.
  private struct WindowStyle: UIViewRepresentable {
    let style: UIUserInterfaceStyle

    final class Probe: UIView {
      private weak var veil: UIView?
      var style = UIUserInterfaceStyle.unspecified {
        didSet {
          guard let window, style != oldValue else { return }
          // The old colors melt into the new ones instead of a hard cut. A picture of the screen
          // fades out above it, because a transition of the window leaves glass out: that would
          // turn dark at once, under words that are still light.
          let old = window.snapshotView(afterScreenUpdates: false)
          veil?.removeFromSuperview()
          window.overrideUserInterfaceStyle = style
          guard let old else { return }
          old.isUserInteractionEnabled = false
          old.accessibilityElementsHidden = true
          window.addSubview(old)
          veil = old
          UIView.animate(withDuration: 0.45, delay: 0.05, options: [.curveEaseInOut]) {
            old.alpha = 0
          } completion: { _ in
            old.removeFromSuperview()
          }
        }
      }
      /// Before the first frame, so a launch never flashes in the other colors.
      override func didMoveToWindow() {
        super.didMoveToWindow()
        window?.overrideUserInterfaceStyle = style
      }
    }

    func makeUIView(context: Context) -> Probe {
      let probe = Probe()
      probe.isUserInteractionEnabled = false
      return probe
    }
    func updateUIView(_ probe: Probe, context: Context) { probe.style = style }
  }
#endif
