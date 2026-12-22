#if os(iOS)
  import SwiftUI
  import TupaTokens
  import TupaUI

  /// Opens the way to delete the account and everything in it. It belongs near the end of the
  /// settings.
  public struct DeleteAccountButton: View {
    @State private var isOpen = false
    public init() {}
    public var body: some View {
      Button { isOpen = true } label: { Text(accountText("Delete account")) }
        .foregroundStyle(.danger)
        .sheet(isPresented: $isOpen) { DeleteAccountSheet() }
    }
  }

  private struct DeleteAccountSheet: View {
    @Environment(AccountStore.self) private var account
    @Environment(\.dismiss) private var dismiss
    @State private var password = ""
    @State private var isOwner = false
    @State private var deleting = false
    @State private var problem: LocalizedStringResource?
    @FocusState private var typing: Bool

    var body: some View {
      NavigationStack {
        ScrollView {
          VStack(alignment: .leading, spacing: 18) {
            Text(accountText("Delete account"))
              .font(tupaFont(30, .semibold, relativeTo: .largeTitle)).foregroundStyle(.ink)
              .accessibilityAddTraits(.isHeader)
            Text(
              accountText(
                "This erases everything you keep in every Tupa app on \(account.server?.display ?? ""), also for the people you share it with. Nobody can bring it back."
              )
            )
            .foregroundStyle(.muted)
            if isOwner {
              Text(
                accountText(
                  "You own this server. Without your account, it has to be installed again to get a new owner."
                )
              )
              .foregroundStyle(.muted).transition(.opacity)
            }
            SecureField(text: $password) {
              Text(accountText("Your password")).foregroundStyle(Color.muted)
            }
            .textContentType(.password).submitLabel(.done)
            .focused($typing)
            .modifier(FieldShape(focused: typing))
            HoldButton(
              String(localized: deleting ? accountText("Deleting") : accountText("Hold to delete for good")),
              action: erase
            )
            .disabled(deleting)
            // The space is always there, so nothing moves when something is wrong.
            Text(problem ?? " ")
              .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.danger)
              .frame(maxWidth: .infinity, minHeight: 44, alignment: .top)
          }
          .fixedSize(horizontal: false, vertical: true)
          .padding(.horizontal, TupaTokens.Space.lg)
        }
        .scrollBounceBehavior(.basedOnSize)
        .scrollDismissesKeyboard(.interactively)
        .toolbar {
          ToolbarItem(placement: .cancellationAction) {
            Button { dismiss() } label: {
              IconLabel(String(localized: accountText("Cancel")), .close, size: 26)
            }
            .disabled(deleting)
          }
        }
      }
      .font(tupaFont(17)).tint(.ink)
      .presentationBackground(.page)
      .presentationCornerRadius(TupaTokens.Radius.sheet)
      .interactiveDismissDisabled(deleting)
      .animation(TupaTokens.Motion.morph, value: isOwner)
      .task { isOwner = (try? await account.isOwner()) ?? false }
    }

    private func erase() {
      problem = password.isEmpty ? accountText("Enter your password.") : nil
      guard problem == nil, !deleting else { return }
      (typing, deleting) = (false, true)
      Task {
        do { try await account.deleteAccount(password: password) } catch {
          problem = explain(error)
          AccessibilityNotification.Announcement(String(localized: problem!)).post()
        }
        deleting = false
      }
    }

    private func explain(_ error: any Error) -> LocalizedStringResource {
      switch error as? AccountError {
      case .wrongPassword: accountText("The password is not correct.")
      case .passkeyRequired:
        accountText("This account has no password. Delete it in a browser, in the settings of your Tupa.")
      case .rejected(503, _): accountText("Not everything is gone yet. Hold again to finish.")
      case .rejected(409, _): accountText("A file is still on its way. Try again in a while.")
      default: TupaAccount.explain(error)
      }
    }
  }
#endif
