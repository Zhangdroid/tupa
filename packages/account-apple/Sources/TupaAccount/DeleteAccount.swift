#if os(iOS)
  import SwiftUI
  import TupaTokens
  import TupaUI

  /// The row that opens the way to delete the account and everything in it.
  public struct DeleteAccountRow: View {
    @State private var isOpen = false
    public init() {}
    public var body: some View {
      SettingRow(
        Text(accountText("Delete account")),
        detail: Text(accountText("Erases everything here, for good."))
      ) {
        Button { isOpen = true } label: { Text(accountText("Delete")) }
          .buttonStyle(SoftButton())
          .accessibilityLabel(Text(accountText("Delete account")))
      }
      .sheet(isPresented: $isOpen) { DeleteAccountSheet() }
    }
  }

  private struct DeleteAccountSheet: View {
    @Environment(AccountStore.self) private var account
    @State private var isOwner = false

    var body: some View {
      ErasingSheet(
        title: accountText("Delete account"),
        hold: accountText("Hold to delete for good"), busy: accountText("Deleting"),
        passkeyOnly: accountText(
          "This account has no password. Delete it in a browser, in the settings of your Tupa."),
        erase: { try await account.deleteAccount(password: $0, leaving: closeSheets) }
      ) {
        Text(
          accountText(
            "This erases everything you keep in every Tupa app on \(account.server?.display ?? ""), also for the people you share it with. Nobody can bring it back."
          )
        )
        if isOwner {
          Text(
            accountText(
              "You own this server. Without your account, it has to be installed again to get a new owner."
            )
          )
          .transition(.opacity)
        }
      }
      .animation(TupaTokens.Motion.morph, value: isOwner)
      .task { isOwner = (try? await account.isOwner()) ?? false }
    }
  }

  /// Says what will be gone, asks for the password and waits for a long press.
  struct ErasingSheet<Words: View>: View {
    let title: LocalizedStringResource
    let hold: LocalizedStringResource
    let busy: LocalizedStringResource
    /// Shown to someone who has only a passkey, which the app cannot use yet.
    let passkeyOnly: LocalizedStringResource
    var uploading = accountText("A file is still on its way. Try again in a while.")
    let erase: @MainActor (_ password: String) async throws -> Void
    @ViewBuilder let words: Words
    @State private var password = ""
    @State private var erasing = false
    @State private var problem: LocalizedStringResource?
    @FocusState private var typing: Bool
    @State private var position = ScrollPosition()
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
      ScrollView {
        VStack(alignment: .leading, spacing: 18) {
          Group { words }.foregroundStyle(.muted)
          SecureField(text: $password) {
            Text(accountText("Your password")).foregroundStyle(Color.muted)
          }
          .textContentType(.password).submitLabel(.done)
          .focused($typing)
          .modifier(FieldShape(focused: typing))
          HoldButton(String(localized: erasing ? busy : hold), action: start)
            .disabled(erasing)
          // The space is always there, so nothing moves when something is wrong.
          Text(problem ?? " ")
            .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.danger)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .top)
        }
        .fixedSize(horizontal: false, vertical: true)
        .padding(.horizontal, TupaTokens.Space.lg).padding(.top, 12)
      }
      .scrollBounceBehavior(.basedOnSize)
      .scrollDismissesKeyboard(.interactively)
      .scrollPosition($position)
      // Above the keyboard the button is in view together with the field, however long the words are.
      .onScrollGeometryChange(for: CGFloat.self) {
        $0.containerSize.height - $0.contentInsets.top - $0.contentInsets.bottom
      } action: { _, _ in
        if typing, !typeSize.isAccessibilitySize { showEnd() }
      }
      .onChange(of: problem == nil) { _, isFine in
        if !isFine { showEnd() }
      }
      .scrolls(
        below: SheetTitle(String(localized: title), close: String(localized: accountText("Cancel")))
          .disabled(erasing)
      )
      .font(tupaFont(17)).foregroundStyle(.ink).tint(.ink)
      .glassSheet()
      .sensoryFeedback(.error, trigger: problem == nil) { _, isFine in !isFine }
      // It is about what was typed before.
      .onChange(of: password) { problem = nil }
      .interactiveDismissDisabled(erasing)
    }

    private func showEnd() {
      withAnimation(reduceMotion ? nil : TupaTokens.Motion.morph) { position.scrollTo(edge: .bottom) }
    }

    private func start() {
      problem = password.isEmpty ? accountText("Enter your password.") : nil
      guard problem == nil, !erasing else { return }
      (typing, erasing) = (false, true)
      Task {
        do { try await erase(password) } catch {
          problem = explain(error)
          AccessibilityNotification.Announcement(String(localized: problem!)).post()
          // When it worked, the sheet closes as it is.
          erasing = false
        }
      }
    }

    private func explain(_ error: any Error) -> LocalizedStringResource {
      switch error as? AccountError {
      case .wrongPassword: accountText("The password is not correct.")
      case .passkeyRequired: passkeyOnly
      case .rejected(503, _): accountText("Not everything is gone yet. Hold again to finish.")
      case .rejected(409, _): uploading
      default: TupaAccount.explain(error)
      }
    }
  }
#endif
