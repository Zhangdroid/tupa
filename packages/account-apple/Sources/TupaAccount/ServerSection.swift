#if os(iOS)
  import SwiftUI
  import TupaTokens
  import TupaUI

  /// Where the data of the person is, in words that need no knowledge of servers, and then its
  /// address. An app says below how the sync stands. Put it in a card.
  public struct ServerSection<Sync: View>: View {
    let lit: Bool
    let sync: Sync
    @Environment(AccountStore.self) private var account

    /// The house is lit while everything has arrived there.
    public init(lit: Bool, @ViewBuilder sync: () -> Sync) { (self.lit, self.sync) = (lit, sync()) }

    public var body: some View {
      VStack(alignment: .leading, spacing: 8) {
        if let server = account.server {
          SettingRow(
            Text(accountText("Your data is kept here")),
            detail: Text(accountText("Everything from your Tupa apps is on this server.")),
            icon: .server, lit: lit)
          Text(verbatim: server.display)
            .font(tupaFont(15, .medium, relativeTo: .subheadline))
            .fixedSize(horizontal: false, vertical: true)
            .textSelection(.enabled)
            .besideIcon()
        }
        sync.besideIcon()
      }
    }
  }
#endif
