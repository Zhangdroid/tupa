#if os(iOS)
  import CoreImage.CIFilterBuiltins
  import SwiftUI
  import TupaAccount
  import TupaMessages
  import TupaRecords
  import TupaTokens
  import TupaUI

  /// The server shows a link once, so the app keeps it until it closes.
  @MainActor private var known: [String: ZoneInvite] = [:]

  /// One link that brings people into a zone. They need no account before: the link makes them one on
  /// this server, and it shows them nothing but this zone.
  public struct InvitationSheet<More: View>: View {
    private enum Step { case making, ready, off, failed }
    let t: Messages
    let zone: String
    let record: String
    let app: String
    let label: String
    let prepare: () throws -> Void
    let more: More
    @Environment(AccountStore.self) private var account
    @Environment(RecordStore.self) private var store
    @Environment(\.locale) private var locale
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var role = MemberRole.edit
    @State private var link: ZoneInvite?
    @State private var step = Step.making
    @State private var attempt = 0

    /// `record` stands for the whole zone. Nobody who joins can delete it. `app` is the path on the
    /// web, such as `trip`, and `label` is what people read before they join. `prepare` runs before
    /// the first link is made, for example to write down who the owner is. `more` stands at the end,
    /// for other ways to share.
    public init(
      _ messages: Messages, zone: String, record: String, app: String, label: String,
      prepare: @escaping () throws -> Void = {}, @ViewBuilder more: () -> More = { EmptyView() }
    ) {
      self.more = more()
      (t, self.zone, self.record, self.app) = (messages, zone, record, app)
      (self.label, self.prepare) = (label, prepare)
    }

    public var body: some View {
      GlassSheet(t("invite.title"), close: t("common.close")) {
        ScrollView {
          VStack(spacing: 20) {
            if store.state == .demo {
              Text(t("invite.demo")).frame(maxWidth: .infinity, alignment: .leading)
            } else {
              Text(t("invite.body", ["label": label])).foregroundStyle(.muted)
                .frame(maxWidth: .infinity, alignment: .leading)
              code
              Segments(
                t("invite.role"), selection: $role,
                items: [(.edit, t("invite.edit")), (.view, t("invite.view"))])
              actions
            }
            more
          }
          .fixedSize(horizontal: false, vertical: true)
          .padding(.horizontal, 24).padding(.top, 8).padding(.bottom, 24)
        }
        .scrollBounceBehavior(.basedOnSize)
      }
      // The samples show no code, so half the screen is enough.
      .presentationDetents(store.state == .demo ? [.medium, .large] : [.large])
      .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: step)
      .task(id: "\(role) \(attempt)") { await make() }
    }

    /// Dark on white in both schemes, because cameras expect it.
    private var code: some View {
      ZStack {
        RoundedRectangle(cornerRadius: 28, style: .continuous).fill(.white)
        if let link, let picture = Self.picture(of: link.link.absoluteString) {
          Image(decorative: picture, scale: 1).interpolation(.none).resizable().scaledToFit()
            .padding(22)
            .opacity(step == .ready ? 1 : 0.08)
            .accessibilityElement().accessibilityLabel(t("invite.code"))
        }
        if step == .making, link == nil { ProgressView() }
        if step == .off || step == .failed {
          VStack(spacing: 14) {
            Text(t(step == .off ? "invite.off" : "invite.failed")).multilineTextAlignment(.center)
            Button(t(step == .off ? "invite.another" : "invite.retry")) { attempt += 1 }
              .buttonStyle(QuietButton())
          }
          .padding(24)
          .transition(.opacity)
        }
      }
      .environment(\.colorScheme, .light)
      .foregroundStyle(.ink)
      .frame(width: 248, height: 248)
    }

    private var actions: some View {
      VStack(spacing: 10) {
        if let link, step == .ready {
          ShareLink(
            item: link.link, subject: Text(label),
            message: Text(t("invite.message", ["label": label]))
          ) { Text(t("invite.send")) }
          .buttonStyle(PrimaryButton())
          // Other words may be on their way from another link.
          .id(link.id)
          Text(
            t(
              "invite.until",
              ["day": link.until.formatted(.dateTime.month(.wide).day().locale(locale))])
          )
          .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
          Button(t("invite.end")) { end() }.buttonStyle(QuietButton())
        }
      }
      // The sheet does not jump while a link is made.
      .frame(maxWidth: .infinity, minHeight: 140, alignment: .top)
    }

    private func make() async {
      guard store.state != .demo else { return }
      let place = zone + role.rawValue
      if let kept = known[place], kept.until > .now {
        (link, step) = (kept, .ready)
        return
      }
      step = .making
      do {
        try prepare()
        // What was made a moment ago may not be on the server yet.
        await store.sync()
        let made = try await account.invite(
          into: zone, record: record, app: app, label: label, as: role)
        known[place] = made
        if !Task.isCancelled { (link, step) = (made, .ready) }
      } catch {
        if !Task.isCancelled { (link, step) = (nil, .failed) }
      }
    }

    private func end() {
      Task {
        do {
          try await account.endInvites(into: zone)
          for role in MemberRole.allCases { known[zone + role.rawValue] = nil }
          (link, step) = (nil, .off)
        } catch {
          (link, step) = (nil, .failed)
        }
      }
    }

    private static func picture(of text: String) -> CGImage? {
      let filter = CIFilter.qrCodeGenerator()
      filter.message = Data(text.utf8)
      filter.correctionLevel = "M"
      return filter.outputImage.flatMap { CIContext().createCGImage($0, from: $0.extent) }
    }
  }

  /// Someone opened an invitation. They read who invites them, make an account or sign in, and join.
  /// Show it above all screens, because signing in replaces them.
  public struct JoinSheet: View {
    private enum Step: Equatable {
      case loading
      case ready(JoinPreview)
      case ended, unreachable
    }
    private enum Field { case name, email, password }
    let t: Messages
    let link: JoinLink
    let joined: (_ zone: String, _ label: String) -> Void
    @Environment(AccountStore.self) private var account
    @Environment(\.openURL) private var openURL
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var step = Step.loading
    @State private var knowsServer = false
    @State private var name = ""
    @State private var email = ""
    @State private var password = ""
    @State private var problem: String?
    @State private var busy = false
    @State private var isIn = false
    @State private var attempt = 0
    @FocusState private var focus: Field?

    /// `joined` gets the zone that is open to this person now.
    public init(
      _ messages: Messages, link: JoinLink,
      joined: @escaping (_ zone: String, _ label: String) -> Void
    ) {
      (t, self.link, self.joined) = (messages, link, joined)
    }

    public var body: some View {
      GlassSheet("", close: t("common.close")) {
        ScrollView {
          VStack(alignment: .leading, spacing: 20) {
            door
            switch step {
            case .loading: ProgressView().frame(maxWidth: .infinity, minHeight: 160)
            case .ready(let preview): invitation(preview)
            case .ended: note("join.ended", "join.endedBody")
            case .unreachable:
              Text(t("join.unreachable"))
              Button(t("join.retry")) { attempt += 1 }.buttonStyle(PrimaryButton())
            }
          }
          .frame(maxWidth: .infinity, alignment: .leading)
          .padding(.horizontal, 24).padding(.bottom, 24)
        }
        .scrollBounceBehavior(.basedOnSize)
        .scrollDismissesKeyboard(.interactively)
      }
      .coversPicture()
      .interactiveDismissDisabled(busy)
      .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: step)
      .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: knowsServer)
      .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: problem)
      .sensoryFeedback(.error, trigger: problem) { _, now in now != nil }
      .task(id: attempt) { await look() }
      .onChange(of: [name, email, password]) { problem = nil }
    }

    /// It opens a little with each step, and wide once someone is in. After the end nobody is home.
    private var door: some View {
      let open: Double =
        switch step {
        case .ready:
          isIn ? 1 : busy ? 0.55 : account.user != nil || !password.isEmpty ? 0.36 : 0.2
        default: 0
        }
      return Wall(lamps: [step == .ended ? 0 : 1], door: open) {
        Color.clear.frame(width: 104, height: 142).wallOpening()
          .padding(.top, 26)
          .frame(maxWidth: 230).frame(height: 168)
      }
      .frame(maxWidth: .infinity).padding(.top, 30).padding(.bottom, 6)
    }

    @ViewBuilder private func invitation(_ preview: JoinPreview) -> some View {
      let who = preview.inviter.name.isEmpty ? t("join.someone") : preview.inviter.name
      if let user = account.user, let server = account.server, server != link.server {
        Headline(t("join.title", ["label": preview.label]), size: 34)
        VStack(alignment: .leading, spacing: 6) {
          Text(t("join.elsewhere", ["server": server.display])).fontWeight(.semibold)
          Text(t("join.elsewhereBody", ["label": preview.label])).foregroundStyle(.muted)
        }
        .accessibilityHint(user.name)
        Button(t("join.browser")) {
          openURL(link.web)
          dismiss()
        }
        .buttonStyle(PrimaryButton())
      } else {
        Headline(t("join.title", ["label": preview.label]), size: 34)
        Text(t(preview.role == .edit ? "join.edit" : "join.view", ["name": who]))
        if let user = account.user {
          // Any web page can open an invitation, so the address is always there to read.
          VStack(alignment: .leading, spacing: 4) {
            Text(link.server.display).fontWeight(.semibold)
            Text(t("join.as", ["name": user.name])).foregroundStyle(.muted)
          }
          trouble
          submit(t("join.join"), ready: true) {}
        } else {
          entry(preview)
        }
      }
    }

    /// Making an account comes first, because most people who are invited have none.
    @ViewBuilder private func entry(_ preview: JoinPreview) -> some View {
      let signsIn = knowsServer || !preview.newAccounts
      let ready =
        !email.isEmpty && password.count >= (signsIn ? 1 : 8)
        && (signsIn || !name.trimmingCharacters(in: .whitespaces).isEmpty)
      let enter = {
        let address = email.trimmingCharacters(in: .whitespaces)
        if signsIn {
          try await account.signIn(server: link.server, email: address, password: password)
        } else {
          try await account.register(
            with: link, name: name.trimmingCharacters(in: .whitespaces), email: address,
            password: password)
        }
      }
      Text(
        t(
          preview.newAccounts ? "join.account" : "join.signInOnly",
          ["server": link.server.display])
      )
      .foregroundStyle(.muted)
      VStack(spacing: 10) {
        if !signsIn {
          field(
            TextField(t("join.name"), text: $name, prompt: prompt("join.name"))
              .textContentType(.name).submitLabel(.next)
              .focused($focus, equals: .name).onSubmit { focus = .email })
        }
        field(
          TextField(t("join.email"), text: $email, prompt: prompt("join.email"))
            .keyboardType(.emailAddress).textContentType(.username)
            .textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(.next)
            .focused($focus, equals: .email).onSubmit { focus = .password })
        let secret = signsIn ? "join.password" : "join.newPassword"
        field(
          SecureField(t(secret), text: $password, prompt: prompt(secret))
            .textContentType(signsIn ? .password : .newPassword).submitLabel(.join)
            .focused($focus, equals: .password)
            // The keyboard covers the button, so its own key joins too.
            .onSubmit { if ready { go(enter) } })
      }
      trouble
      VStack(spacing: 10) {
        submit(t(signsIn ? "join.signIn" : "join.create"), ready: ready, enter: enter)
        if preview.newAccounts {
          Button(t(signsIn ? "join.newHere" : "join.haveAccount")) {
            problem = nil
            knowsServer.toggle()
          }
          .buttonStyle(QuietButton()).disabled(busy)
        }
      }
    }

    @ViewBuilder private var trouble: some View {
      if let problem {
        Text(problem).font(tupaFont(15, .medium, relativeTo: .subheadline)).foregroundStyle(.danger)
          .transition(.opacity)
      }
    }
    @ViewBuilder private func note(_ title: String, _ detail: String) -> some View {
      Headline(t(title), size: 34)
      Text(t(detail)).foregroundStyle(.muted)
      Button(t("common.close")) { dismiss() }.buttonStyle(PrimaryButton())
    }
    private func prompt(_ key: String) -> Text { Text(t(key)).foregroundStyle(Color.muted) }
    private func field(_ content: some View) -> some View {
      content.padding(.horizontal, 20).frame(minHeight: TupaTokens.Size.field)
        .background(
          .formField, in: .rect(cornerRadius: TupaTokens.Radius.field, style: .continuous))
    }

    private func submit(
      _ title: String, ready: Bool, enter: @escaping () async throws -> Void
    ) -> some View {
      Button {
        go(enter)
      } label: {
        ZStack {
          Text(title).opacity(busy ? 0 : 1)
          if busy { ProgressView().tint(Color.onInk) }
        }
      }
      .buttonStyle(PrimaryButton()).disabled(!ready || busy)
    }

    private func go(_ enter: @escaping () async throws -> Void) {
      guard !busy else { return }
      focus = nil
      problem = nil
      busy = true
      Task {
        defer { busy = false }
        do {
          // A first try may have signed in already and then lost the connection.
          if account.user == nil { try await enter() }
          let zone = try await account.join(link)
          guard case .ready(let preview) = step else { return }
          isIn = true
          // The door is seen to open before the sheet leaves.
          if !reduceMotion { try? await Task.sleep(for: .milliseconds(650)) }
          dismiss()
          joined(zone, preview.label)
        } catch AccountError.invitationEnded {
          step = .ended
        } catch {
          problem = t(Self.message(for: error))
        }
      }
    }

    private static func message(for error: any Error) -> String {
      switch error as? AccountError {
      case .emailTaken: "join.taken"
      case .wrongPassword: "join.wrong"
      case .tooManyAttempts: "join.tooMany"
      case .passkeyRequired: "join.passkey"
      case .unreachable: "join.unreachable"
      default: "join.failed"
      }
    }

    private func look() async {
      if step == .unreachable { step = .loading }
      do {
        step = .ready(try await account.preview(link))
      } catch AccountError.invitationEnded {
        step = .ended
      } catch {
        if !Task.isCancelled { step = .unreachable }
      }
    }
  }
#endif
