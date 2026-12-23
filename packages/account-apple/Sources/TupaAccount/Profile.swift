#if os(iOS)
  import SwiftUI
  import TupaIcons
  import TupaTokens
  import TupaUI

  /// The person: face, name and address. The card opens them. Put it first in the settings.
  public struct AccountSection: View {
    @Environment(AccountStore.self) private var account
    @State private var isOpen = false
    @Environment(\.dynamicTypeSize) private var typeSize
    public init() {}

    public var body: some View {
      // Beside the face, large text would break inside a name.
      let stack =
        typeSize.isAccessibilitySize
        ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12)) : AnyLayout(HStackLayout(spacing: 16))
      if let user = account.user {
        Button { isOpen = true } label: {
          stack {
            AccountAvatar(size: 68)
            VStack(alignment: .leading, spacing: 4) {
              Text(verbatim: user.name).font(tupaFont(23, .bold, relativeTo: .title2))
              Text(verbatim: user.email)
              .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
            }
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            TupaIconView(.edit).frame(width: 22, height: 22).foregroundStyle(.muted)
          }
          .card()
        }
        .buttonStyle(CardButton())
        .accessibilityHint(Text(accountText("About you")))
        .sheet(isPresented: $isOpen) { PersonSheet() }
      }
    }
  }

  /// Where the person is signed in, with a way to sign out a lost phone. Put it in a card.
  public struct DevicesSection: View {
    @Environment(AccountStore.self) private var account
    @State private var devices: [AccountDevice] = []
    public init() {}

    public var body: some View {
      if account.user != nil {
        let here = devices.first(where: \.current)?.label
        Fold(
          Text(accountText("Your devices")),
          summary: Text(
            devices.count > 1
              ? accountText("\(devices.count) signed in")
              : here.map { "\($0)" } ?? accountText("This device")),
          icon: .phone
        ) {
          DevicesList($devices)
        }
        .task(id: account.user?.id) { if let all = try? await account.devices() { devices = all } }
      }
    }
  }

  /// The devices themselves. It asks the server when it appears.
  public struct DevicesList: View {
    @Binding var devices: [AccountDevice]
    @Environment(AccountStore.self) private var account
    @Environment(\.locale) private var locale
    @State private var problem: LocalizedStringResource?
    public init(_ devices: Binding<[AccountDevice]>) { _devices = devices }

    public var body: some View {
      // This device is known at once and without a connection. The others follow.
      let here = devices.first(where: \.current)?.label
      VStack(alignment: .leading, spacing: 12) {
        Text(problem ?? accountText("Signing out a device ends every Tupa app on it."))
          .font(tupaFont(15, relativeTo: .subheadline))
          .foregroundStyle(problem == nil ? .muted : .danger).contentTransition(.opacity)
          .fixedSize(horizontal: false, vertical: true)
        SettingRow(
          Text(here.map { "\($0)" } ?? accountText("This device")),
          detail: here == nil ? nil : Text(accountText("This device")), icon: .phone)
        ForEach(devices.filter { !$0.current }) { device in
          SettingRow(
            Text(device.label.map { "\($0)" } ?? accountText("Unnamed device")),
            detail: Text(
              accountText("Since \(device.since.formatted(.dateTime.month().day().locale(locale)))")),
            icon: isPhone(device) ? .phone : .computer, lit: false, hasLongAction: true
          ) {
            HoldButton(String(localized: accountText("Hold to end")), small: true) { end(device) }
          }
          .transition(.opacity.combined(with: .scale(scale: 0.96)))
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .animation(TupaTokens.Motion.morph, value: devices.map(\.id))
      .task {
        do {
          devices = try await account.devices()
          problem = nil
        } catch where devices.isEmpty && !Task.isCancelled {
          // Without a connection the list would be empty for no reason.
          problem = explain(error)
        } catch {}
      }
    }

    private func isPhone(_ device: AccountDevice) -> Bool {
      let label = device.label?.lowercased() ?? ""
      return label.contains("phone") || label.contains("android")
    }

    private func end(_ device: AccountDevice) {
      problem = nil
      Task {
        do {
          try await account.signOut(device)
          devices.removeAll { $0.id == device.id }
        } catch { problem = explain(error) }
      }
    }
  }

  /// Signs this device out after a long press. Put it last in the card of the account.
  public struct SignOutButton: View {
    @Environment(AccountStore.self) private var account
    @State private var problem: LocalizedStringResource?
    public init() {}

    public var body: some View {
      if account.user != nil {
        VStack(alignment: .leading, spacing: 8) {
          HoldButton(String(localized: accountText("Hold to sign out"))) {
            problem = nil
            Task {
              await closeSheets()
              do { try await account.signOut() } catch { problem = explain(error) }
            }
          }
          if let problem {
            Text(problem).font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.danger)
              .transition(.opacity)
          }
        }
        .animation(TupaTokens.Motion.morph, value: problem == nil)
      }
    }
  }

  /// What a card is about, and one line that explains it.
  struct CardTitle: View {
    let title: LocalizedStringResource
    let detail: LocalizedStringResource
    let isProblem: Bool
    init(_ title: LocalizedStringResource, _ detail: LocalizedStringResource, isProblem: Bool = false) {
      (self.title, self.detail, self.isProblem) = (title, detail, isProblem)
    }
    var body: some View {
      VStack(alignment: .leading, spacing: 4) {
        Text(title).font(tupaFont(20, .bold, relativeTo: .title3)).accessibilityAddTraits(.isHeader)
        Text(detail).font(tupaFont(15, relativeTo: .subheadline))
          .foregroundStyle(isProblem ? .danger : .muted).contentTransition(.opacity)
      }
      .fixedSize(horizontal: false, vertical: true)
    }
  }
#endif
