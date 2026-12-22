#if os(iOS)
  import SwiftUI
  import TupaIcons
  import TupaTokens
  import TupaUI

  /// The signed-in person: their photo, the first letter of their name, or a figure.
  public struct AccountAvatar: View {
    let size: CGFloat
    @Environment(AccountStore.self) private var account
    public init(size: CGFloat = 40) { self.size = size }

    public var body: some View {
      ZStack {
        Circle().fill(Color(TupaTokens.ColorValue.stone))
        if let picture = account.photo.flatMap(UIImage.init(data:)) {
          Image(uiImage: picture).resizable().scaledToFill()
        } else if let letter = account.user?.name.first {
          Text(verbatim: letter.uppercased()).font(tupaFont(size * 0.42, .semibold)).fixedSize()
            .dynamicTypeSize(.large)
        } else {
          TupaIconView(.person).frame(width: size * 0.56, height: size * 0.56)
        }
      }
      .foregroundStyle(Color(TupaTokens.ColorValue.onPhoto))
      .frame(width: size, height: size)
      .clipShape(.circle)
      .accessibilityHidden(true)
    }
  }

  /// Stands at the top right of every app and opens the settings.
  public struct AccountAvatarButton: View {
    let label: String
    let action: () -> Void
    public init(_ label: String, action: @escaping () -> Void) {
      (self.label, self.action) = (label, action)
    }
    public var body: some View {
      Button(action: action) {
        AccountAvatar().frame(width: TupaTokens.Size.touch, height: TupaTokens.Size.touch)
          // The corners answer too, so that a tap beside the round picture is not lost.
          .contentShape(.rect)
      }
      .buttonStyle(Pressed())
      .accessibilityLabel(label)
    }
    private struct Pressed: ButtonStyle {
      @Environment(\.accessibilityReduceMotion) private var reduceMotion
      func makeBody(configuration: Configuration) -> some View {
        configuration.label
          .scaleEffect(configuration.isPressed && !reduceMotion ? 0.94 : 1)
          .animation(TupaTokens.Motion.lift, value: configuration.isPressed)
      }
    }
  }

  /// The person: photo, name, server and signing out. Put it first in an app's settings `Form`.
  public struct AccountSection: View {
    @Environment(AccountStore.self) private var account
    @State private var changingPhoto = false
    @State private var changingName = false
    @State private var name = ""
    @State private var problem: LocalizedStringResource?
    public init() {}

    public var body: some View {
      if let user = account.user, let server = account.server {
        Section {
          HStack(spacing: 16) {
            AccountAvatar(size: 64)
            VStack(alignment: .leading, spacing: 2) {
              Text(verbatim: user.name).font(tupaFont(20, .semibold, relativeTo: .title3))
              Group {
                Text(verbatim: user.email)
                Text(verbatim: server.display)
              }
              .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
            }
          }
          .padding(.vertical, 6)
          .accessibilityElement(children: .combine)
          // It would start at the letter in the photo.
          .alignmentGuide(.listRowSeparatorLeading) { _ in 0 }
          Button { changingPhoto = true } label: {
            Text(user.photo == nil ? accountText("Add a photo") : accountText("Change photo"))
          }
          // A section repeats its modifiers on every row, and several sheets close each other.
          .sheet(isPresented: $changingPhoto) { PhotoSheet() }
          Button {
            name = user.name
            changingName = true
          } label: {
            Text(accountText("Change name"))
          }
          .alert(Text(accountText("Change name")), isPresented: $changingName) {
            TextField(text: $name) { Text(accountText("Name")) }.textContentType(.name)
            Button(role: .cancel) {} label: { Text(accountText("Cancel")) }
            Button(action: rename) { Text(accountText("Save")) }
          }
          HoldButton(String(localized: accountText("Hold to sign out"))) {
            problem = nil
            Task {
              do { try await account.signOut() } catch { problem = explain(error) }
            }
          }
          .listRowSeparator(.hidden, edges: .top)
        } footer: {
          Text(problem ?? accountText("Signs out every Tupa app on this device."))
            .foregroundStyle(problem == nil ? .muted : .danger)
        }
      }
    }

    private func rename() {
      let next = name.trimmingCharacters(in: .whitespacesAndNewlines)
      problem = nil
      guard !next.isEmpty, next != account.user?.name else { return }
      Task {
        do { try await account.rename(String(next.prefix(100))) } catch { problem = explain(error) }
      }
    }
  }

  /// Where the person is signed in, with a way to sign out a lost phone.
  public struct DevicesSection: View {
    @Environment(AccountStore.self) private var account
    @Environment(\.locale) private var locale
    @State private var devices: [AccountDevice] = []
    @State private var problem: LocalizedStringResource?
    public init() {}

    public var body: some View {
      if account.user != nil {
        Section {
          ForEach(devices) { device in
            HStack {
              VStack(alignment: .leading, spacing: 2) {
                Text(device.label.map { "\($0)" } ?? accountText("Unnamed device"))
                Text(
                  device.current
                    ? accountText("This device")
                    : accountText("Since \(device.since.formatted(.dateTime.month().day().locale(locale)))")
                )
                .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
              }
              .accessibilityElement(children: .combine)
              Spacer()
              if !device.current {
                HoldButton(String(localized: accountText("Hold to end"))) { end(device) }
                  .frame(width: 140)
              }
            }
          }
        } header: {
          Text(accountText("Your devices"))
        } footer: {
          Text(problem ?? accountText("Signing out a device ends every Tupa app on it."))
            .foregroundStyle(problem == nil ? .muted : .danger)
        }
        .task(id: account.user?.id) {
          do {
            devices = try await account.devices()
          } catch where devices.isEmpty && !Task.isCancelled {
            // Without a connection the list would be empty for no reason.
            problem = explain(error)
          } catch {}
        }
      }
    }

    private func end(_ device: AccountDevice) {
      problem = nil
      Task {
        do {
          try await account.signOut(device)
          withAnimation { devices.removeAll { $0.id == device.id } }
        } catch { problem = explain(error) }
      }
    }
  }
#endif
