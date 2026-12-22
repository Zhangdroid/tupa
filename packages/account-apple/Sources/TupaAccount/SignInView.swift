#if os(iOS)
  import SwiftUI
  import TupaIcons
  import TupaTokens

  /// Asks for the server first, then for the account on it.
  public struct SignInView<Artwork: View>: View {
    private enum Step { case server, account }
    private enum Field { case server, email, password }

    private let app: String
    private let guide: URL
    private let artwork: Artwork
    @Environment(AccountStore.self) private var account
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @AppStorage("tupa.lastServer") private var address = ""
    @State private var server: ServerAddress?
    @State private var step = Step.server
    @State private var email = ""
    @State private var password = ""
    @State private var problem: LocalizedStringResource?
    @State private var work: Task<Void, Never>?
    @State private var scanning = false
    @FocusState private var focus: Field?

    /// `guide` explains how to set up a server, for people who have none. The view has no background,
    /// so artwork can also stand behind it.
    public init(
      app: String,
      guide: URL = URL(string: "https://github.com/Zhangdroid/tupa#run-it")!,
      @ViewBuilder artwork: () -> Artwork
    ) {
      self.app = app
      self.guide = guide
      self.artwork = artwork()
    }

    public var body: some View {
      GeometryReader { area in
        ScrollView {
          VStack(alignment: .leading, spacing: 0) {
            artwork
              .frame(maxWidth: .infinity, minHeight: max(120, area.size.height * 0.3))
              .accessibilityHidden(true)
            heading
            ZStack(alignment: .top) {
              if step == .server { serverForm.transition(slide(from: .leading)) }
              if step == .account { accountForm.transition(slide(from: .trailing)) }
            }
            .padding(.top, TupaTokens.Space.lg)
          }
          .frame(maxWidth: 440, minHeight: area.size.height, alignment: .bottom)
          .frame(maxWidth: .infinity)
          .padding(.horizontal, TupaTokens.Space.lg)
          .padding(.bottom, TupaTokens.Space.lg)
        }
        .scrollBounceBehavior(.basedOnSize)
        .scrollDismissesKeyboard(.interactively)
      }
      .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: step)
      .onDisappear { work?.cancel() }
      .fullScreenCover(isPresented: $scanning) {
        CodeScanner { link in
          scanning = false
          run { try await account.signIn(with: link) }
        }
      }
    }

    private var heading: some View {
      VStack(alignment: .leading, spacing: 6) {
        Text(step == .server ? accountText("Where is your Tupa?") : accountText("Sign in"))
          .font(tupaFont(30, .semibold, relativeTo: .largeTitle))
          .foregroundStyle(Color(TupaTokens.ColorValue.ink))
          .accessibilityAddTraits(.isHeader)
          .contentTransition(.opacity)
        Text(
          step == .server
            ? accountText("\(app) keeps your data on a server you own.")
            : accountText("Once is enough for every Tupa app on this device.")
        )
        .font(tupaFont(16, relativeTo: .callout))
        .foregroundStyle(Color(TupaTokens.ColorValue.muted))
        .contentTransition(.opacity)
        .fixedSize(horizontal: false, vertical: true)
      }
    }

    private var serverForm: some View {
      VStack(spacing: TupaTokens.Space.sm) {
        TextField(text: $address, prompt: hint(Text(verbatim: "my.example.com"))) {
          Text(accountText("Server address"))
        }
        .keyboardType(.URL).textContentType(.URL).submitLabel(.continue)
        .focused($focus, equals: .server)
        .modifier(FieldShape(focused: focus == .server))
        .onSubmit(connect)
        message
        Button(action: connect) { Text(accountText("Continue")) }
          .buttonStyle(PrimaryButtonStyle(busy: work != nil))
          .disabled(address.isEmpty || work != nil)
        if CodeScanner.supported {
          Button {
            problem = nil
            focus = nil
            scanning = true
          } label: {
            Text(accountText("Scan a code"))
          }
          .modifier(QuietAction())
          .disabled(work != nil)
        }
        Link(destination: guide) { Text(accountText("I don't have a server yet")) }
          .modifier(QuietAction())
      }
      .modifier(PlainEntry())
    }

    private var accountForm: some View {
      VStack(spacing: TupaTokens.Space.sm) {
        TextField(text: $email, prompt: hint(Text(accountText("Email")))) { Text(accountText("Email")) }
          .keyboardType(.emailAddress).textContentType(.username).submitLabel(.next)
          .focused($focus, equals: .email)
          .modifier(FieldShape(focused: focus == .email))
          .onSubmit { focus = .password }
        SecureField(text: $password, prompt: hint(Text(accountText("Password")))) { Text(accountText("Password")) }
          .textContentType(.password).submitLabel(.go)
          .focused($focus, equals: .password)
          .modifier(FieldShape(focused: focus == .password))
          .onSubmit(signIn)
        message
        Button(action: signIn) { Text(accountText("Sign in")) }
          .buttonStyle(PrimaryButtonStyle(busy: work != nil))
          .disabled(email.isEmpty || password.isEmpty || work != nil)
        Button {
          problem = nil
          step = .server
        } label: {
          HStack(spacing: 6) {
            TupaIconView(.down).frame(width: 20).rotationEffect(.degrees(90))
            Text(verbatim: server?.display ?? "")
          }
        }
        .accessibilityLabel(Text(accountText("Change server, \(server?.display ?? "")")))
        .modifier(QuietAction())
        .disabled(work != nil)
      }
      .modifier(PlainEntry())
    }

    /// Always takes up two lines, so an error never moves the form at any text size.
    private var message: some View {
      Text(problem ?? " ")
        .font(tupaFont(14, relativeTo: .footnote))
        .foregroundStyle(Color(TupaTokens.ColorValue.danger))
        .lineLimit(2, reservesSpace: true)
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .padding(.horizontal, 20)
        .accessibilityHidden(problem == nil)
    }

    private func connect() {
      run {
        let next = try ServerAddress(address)
        try await account.check(next)
        server = next
        address = next.display
        step = .account
        focus = .email
      }
    }

    private func signIn() {
      guard let server else { return }
      run {
        try await account.signIn(server: server, email: email, password: password)
        password = ""
      }
    }

    private func run(_ action: @escaping @MainActor () async throws -> Void) {
      guard work == nil else { return }
      problem = nil
      work = Task {
        do { try await action() } catch is CancellationError {} catch {
          problem = Self.explain(error)
          AccessibilityNotification.Announcement(String(localized: Self.explain(error))).post()
        }
        work = nil
      }
    }

    private func slide(from edge: Edge) -> AnyTransition {
      reduceMotion ? .opacity : .move(edge: edge).combined(with: .opacity)
    }

    private static func explain(_ error: any Error) -> LocalizedStringResource {
      switch error as? AccountError {
      case .address: accountText("Enter an address such as my.example.com.")
      case .insecure: accountText("This address is not secure. Use one that starts with https.")
      case .notTupa: accountText("There is no Tupa server at this address.")
      case .unreachable: accountText("Could not reach the server. Check the address and your connection.")
      case .wrongPassword: accountText("The email or password is not correct.")
      case .passkeyRequired:
        accountText("This account needs a passkey, which this app cannot use yet.")
      case .notPairingCode: accountText("This is not a Tupa sign-in code.")
      case .pairingCodeExpired:
        accountText("This code no longer works. Show a new one and scan it.")
      case .tooManyAttempts: accountText("Too many attempts. Try again in 15 minutes.")
      default: accountText("Something went wrong. Try again.")
      }
    }
  }

  extension SignInView where Artwork == EmptyView {
    public init(app: String) { self.init(app: app) { EmptyView() } }
  }

  /// The account rows for an app's settings `Form` or `List`.
  public struct AccountSection: View {
    @Environment(AccountStore.self) private var account
    @State private var confirming = false
    @State private var failed = false
    public init() {}

    public var body: some View {
      if let user = account.user, let server = account.server {
        Section {
          VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: user.name).font(tupaFont(17, .medium, relativeTo: .body))
            Text(verbatim: user.email).font(tupaFont(14, relativeTo: .footnote))
              .foregroundStyle(Color(TupaTokens.ColorValue.muted))
          }
          .accessibilityElement(children: .combine)
          LabeledContent {
            Text(verbatim: server.display)
          } label: {
            Text(accountText("Server"))
          }
          Button(role: .destructive) {
            confirming = true
          } label: {
            Text(accountText("Sign out"))
          }
          .confirmationDialog(
            Text(accountText("Sign out of every Tupa app on this device?")), isPresented: $confirming,
            titleVisibility: .visible
          ) {
            Button(role: .destructive) {
              Task {
                do { try await account.signOut() } catch { failed = true }
              }
            } label: {
              Text(accountText("Sign out"))
            }
          }
          .alert(Text(accountText("Something went wrong. Try again.")), isPresented: $failed) {}
        } header: {
          Text(accountText("Account"))
        }
      }
    }
  }

  private struct PlainEntry: ViewModifier {
    func body(content: Content) -> some View {
      content.textInputAutocapitalization(.never).autocorrectionDisabled()
    }
  }

  private struct QuietAction: ViewModifier {
    func body(content: Content) -> some View {
      content
        .font(tupaFont(15, relativeTo: .subheadline))
        .foregroundStyle(Color(TupaTokens.ColorValue.muted))
        .frame(minHeight: TupaTokens.Size.touch)
    }
  }

  /// An example in an empty field. The color of the system is too faint to read.
  private func hint(_ text: Text) -> Text {
    text.foregroundStyle(Color(TupaTokens.ColorValue.muted))
  }

  func accountText(_ key: String.LocalizationValue) -> LocalizedStringResource {
    LocalizedStringResource(key, bundle: .atURL(Bundle.module.bundleURL))
  }
#endif
