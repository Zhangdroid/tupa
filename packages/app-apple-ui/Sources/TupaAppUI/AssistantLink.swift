#if os(iOS)
  import Foundation
  import TupaAccount
  // An app names it in its own session.
  @_exported import TupaAssistant

  extension Assistant {
    /// The assistant of whoever is signed in. `app` is the path of the app on the web, or nil in the
    /// main app. `person` tells two people on this device apart.
    public convenience init(_ account: AccountStore, app: String?, person: String) {
      self.init(
        app: app, user: person, defaults: .standard,
        request: { path, method, body in
          do {
            return try await account.data(path, method: method, body: body)
          } catch AccountError.rejected(let status, let code) {
            throw AssistantRefusal(status: status, code: code)
          }
        },
        stream: { path, body in
          do {
            return try await account.lines(path, body: body)
          } catch AccountError.rejected(let status, let code) {
            throw AssistantRefusal(status: status, code: code)
          }
        })
    }
  }
#endif
