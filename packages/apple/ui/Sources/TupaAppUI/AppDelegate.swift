#if os(iOS)
  import UIKit

  /// Keeps the window buttons of iPadOS off the buttons of the app. An app for iPhone runs in a window
  /// on an iPad, and its three dots lie on the top left corner of the page, where Back and Close are.
  /// Every app names it once: `@UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate`.
  public final class AppDelegate: NSObject, UIApplicationDelegate {
    public func application(
      _ application: UIApplication, configurationForConnecting session: UISceneSession,
      options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
      let configuration = UISceneConfiguration(name: nil, sessionRole: session.role)
      configuration.delegateClass = WindowDelegate.self
      return configuration
    }
  }

  /// SwiftUI has no word for this and passes the question on. Links still go to `onOpenURL`.
  private final class WindowDelegate: NSObject, UIWindowSceneDelegate {
    /// The small dots fit into the safe area above the page, so no view has to make room.
    func preferredWindowingControlStyle(for scene: UIWindowScene)
      -> UIWindowScene.WindowingControlStyle
    { .minimal }
  }
#endif
