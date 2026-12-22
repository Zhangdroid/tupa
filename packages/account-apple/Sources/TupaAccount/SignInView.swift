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
    @Environment(\.dynamicTypeSize) private var typeSize
    @AppStorage("tupa.lastServer") private var address = ""
    @State private var server: ServerAddress?
    @State private var step = Step.server
    @State private var email = ""
    @State private var password = ""
    @State private var problem: LocalizedStringResource?
    @State private var work: Task<Void, Never>?
    @State private var scanning = false
    /// The second step is taller. Its height is known only once it is laid out.
    @State private var height: CGFloat = 0
    /// The height of the words, the fields and the buttons.
    @State private var form: CGFloat = 0
    /// The parts of the second step that a small phone has to show above its keyboard.
    @State private var title: CGFloat = 0
    @State private var detail: CGFloat = 0
    @State private var fields: CGFloat = 0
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
        ScrollViewReader { pages in
          ScrollView {
            VStack(alignment: .leading, spacing: 0) {
              let room = pictureHeight(in: area.size.height)
              let tight = isTight(in: area.size.height)
              ZStack {
                if room >= 90 { artwork.transition(.opacity) }
              }
              .frame(maxWidth: .infinity, minHeight: room, maxHeight: .infinity)
              .accessibilityHidden(true)
              VStack(alignment: .leading, spacing: 0) {
                // The second step lies deeper than the first, as a page would.
                ZStack(alignment: .bottomLeading) {
                  if step == .server {
                    heading(
                      accountText("Where is your Tupa?"),
                      accountText("\(app) keeps your data on a server you own.")
                    )
                    .transition(.page(.back, reduceMotion: reduceMotion))
                  } else {
                    heading(
                      accountText("Sign in"),
                      accountText("Once is enough for every Tupa app on this device."),
                      tight: tight
                    )
                    .transition(.page(.deeper, reduceMotion: reduceMotion))
                  }
                }
                .arrives(1)
                ZStack(alignment: .top) {
                  if step == .server {
                    serverForm.transition(.page(.back, reduceMotion: reduceMotion))
                  } else {
                    accountForm.transition(.page(.deeper, reduceMotion: reduceMotion))
                  }
                }
                .padding(.top, TupaTokens.Space.lg)
              }
              .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { new in
                // The picture gives way to a taller step or a longer error with motion.
                withAnimation(form == 0 || reduceMotion ? nil : TupaTokens.Motion.morph) {
                  form = new
                }
              }
              .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: tight)
              // The title, the fields and the button move up and down as one.
              .geometryGroup()
            }
            // The space below counts too, or the page would always scroll a little.
            .frame(
              maxWidth: 440, minHeight: max(0, area.size.height - TupaTokens.Space.lg),
              alignment: .bottom)
            .frame(maxWidth: .infinity)
            .padding(.horizontal, TupaTokens.Space.lg)
            .padding(.bottom, TupaTokens.Space.lg)
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height = $0 }
          }
          .scrollBounceBehavior(.basedOnSize)
          .scrollDismissesKeyboard(.interactively)
          .scrollEdgeEffectStyle(.soft, for: .top)
          // When the keyboard comes, the button stays in view and the picture gives way. Large text
          // needs the room for the field itself.
          .task(id: [area.size.height, height, focus == nil ? 0 : 1]) {
            guard focus != nil, !typeSize.isAccessibilitySize else { return }
            // The next field takes over as its form appears, and that would stop the scrolling.
            try? await Task.sleep(for: .milliseconds(60))
            guard !Task.isCancelled else { return }
            withAnimation(reduceMotion ? nil : TupaTokens.Motion.morph) {
              pages.scrollTo(step, anchor: .bottom)
            }
          }
        }
      }
      .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: step)
      .sensoryFeedback(.error, trigger: problem == nil) { _, isFine in !isFine }
      .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: problem == nil)
      // It is about what was typed before.
      .onChange(of: [address, email, password]) { if work == nil { problem = nil } }
      .onDisappear { work?.cancel() }
      .fullScreenCover(isPresented: $scanning) {
        CodeScanner { link in
          scanning = false
          run { try await account.signIn(with: link) }
        }
      }
    }

    /// With the keyboard up, the picture takes only what the form leaves. Large text scrolls instead.
    private func pictureHeight(in height: CGFloat) -> CGFloat {
      let full = max(120, height * 0.3)
      if form == 0 || typeSize.isAccessibilitySize { return full }
      return min(full, max(0, height - TupaTokens.Space.lg - form))
    }

    /// Whether the keyboard of a small phone leaves too little for the title, the fields and the whole
    /// button. The line below the title gives way then. It counts also while it is away, or it would
    /// come and go. So does the bar for passwords, which some keyboards show for one field only.
    private func isTight(in height: CGFloat) -> Bool {
      let bar: CGFloat = 44
      return step == .account && !typeSize.isAccessibilitySize
        && title + detail + TupaTokens.Space.lg + fields + bar > height
    }

    private func heading(
      _ words: LocalizedStringResource, _ more: LocalizedStringResource, tight: Bool = false
    ) -> some View {
      VStack(alignment: .leading, spacing: 0) {
        Text(words)
          .font(tupaFont(30, .semibold, relativeTo: .largeTitle))
          .fixedSize(horizontal: false, vertical: true)
          .foregroundStyle(Color(TupaTokens.ColorValue.ink))
          .accessibilityAddTraits(.isHeader)
          .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { title = $0 }
        Text(more)
          .font(tupaFont(16, relativeTo: .callout))
          .foregroundStyle(Color(TupaTokens.ColorValue.muted))
          .fixedSize(horizontal: false, vertical: true)
          .padding(.top, 6)
          .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { detail = $0 }
          .opacity(tight ? 0 : 1)
          .animation(.easeOut(duration: reduceMotion ? 0.12 : tight ? 0.14 : 0.3), value: tight)
          .frame(height: tight ? 0 : nil, alignment: .top)
          .clipped()
          .accessibilityHidden(tight)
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
        .arrives(2)
        message
        Button(action: connect) { Text(accountText("Continue")) }
          .buttonStyle(PrimaryButtonStyle(busy: work != nil))
          .disabled(address.isEmpty || work != nil)
          .arrives(3)
          .id(Step.server)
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
          .arrives(4)
        }
        Link(destination: guide) { Text(accountText("I don't have a server yet")) }
          .modifier(QuietAction())
          .arrives(5)
      }
      .modifier(PlainEntry())
    }

    private var accountForm: some View {
      VStack(spacing: TupaTokens.Space.sm) {
        VStack(spacing: TupaTokens.Space.sm) {
          TextField(text: $email, prompt: hint(Text(accountText("Email")))) { Text(accountText("Email")) }
            .keyboardType(.emailAddress).textContentType(.username).submitLabel(.next)
            .focused($focus, equals: .email)
            .modifier(FieldShape(focused: focus == .email))
            .onSubmit { focus = .password }
            .arrives(0)
          SecureField(text: $password, prompt: hint(Text(accountText("Password")))) { Text(accountText("Password")) }
            .textContentType(.password).submitLabel(.go)
            .focused($focus, equals: .password)
            .modifier(FieldShape(focused: focus == .password))
            .onSubmit(signIn)
            .arrives(1)
          message
          Button(action: signIn) { Text(accountText("Sign in")) }
            .buttonStyle(PrimaryButtonStyle(busy: work != nil))
            .disabled(email.isEmpty || password.isEmpty || work != nil)
            .arrives(2)
        }
        .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { fields = $0 }
        .id(Step.account)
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
        .arrives(3)
      }
      .modifier(PlainEntry())
    }

    /// Always takes up one line, which holds nearly every error. For a longer one the form makes room.
    private var message: some View {
      ZStack(alignment: .topLeading) {
        Text(verbatim: " ").accessibilityHidden(true)
        if let problem {
          // The words appear once the button has moved out of their way, and are gone before it is back.
          Text(problem)
            .lineLimit(2)
            .fixedSize(horizontal: false, vertical: true)
            .transition(
              .asymmetric(
                insertion: .opacity.animation(
                  .easeOut(duration: 0.2).delay(reduceMotion ? 0 : 0.14)),
                removal: .opacity.animation(.easeOut(duration: 0.08))))
        }
      }
      .font(tupaFont(14, relativeTo: .footnote))
      .foregroundStyle(Color(TupaTokens.ColorValue.danger))
      .frame(maxWidth: .infinity, alignment: .topLeading)
      .padding(.horizontal, 20)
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
          problem = explain(error)
          AccessibilityNotification.Announcement(String(localized: explain(error))).post()
        }
        work = nil
      }
    }
  }

  extension SignInView where Artwork == EmptyView {
    public init(app: String) { self.init(app: app) { EmptyView() } }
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
  func hint(_ text: Text) -> Text {
    text.foregroundStyle(Color(TupaTokens.ColorValue.muted))
  }

  /// What went wrong, for people.
  func explain(_ error: any Error) -> LocalizedStringResource {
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

  func accountText(_ key: String.LocalizationValue) -> LocalizedStringResource {
    LocalizedStringResource(key, bundle: .atURL(Bundle.module.bundleURL))
  }
#endif
