#if os(iOS)
  import SwiftUI
  import TupaAccount
  import TupaAssistant
  import TupaMessages
  import TupaTokens
  import TupaUI

  /// The card in the settings of every app. It says whether the assistant can answer and who does.
  struct AssistantCard: View {
    let t: Messages
    @Environment(Assistant.self) private var assistant: Assistant?
    @State private var isOpen = false
    @State private var offer: AssistantOffer?
    @State private var problem: String?

    var body: some View {
      if let assistant {
        VStack(alignment: .leading, spacing: 14) {
          HStack(spacing: 12) {
            WatchfulFace(lit: assistant.state?.canAnswer == true)
            Text(t("assistant.title")).font(tupaFont(20, .bold, relativeTo: .title3))
              .accessibilityAddTraits(.isHeader)
          }
          Text(detail(assistant.state)).font(tupaFont(15, relativeTo: .subheadline))
            .foregroundStyle(.muted).fixedSize(horizontal: false, vertical: true)
            .contentTransition(.opacity)
          if let problem {
            Text(problem).font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.danger)
              .fixedSize(horizontal: false, vertical: true)
          }
          if let asks = assistant.state?.asks {
            Button(t("assistant.turnOn")) { offer = asks }.buttonStyle(SoftButton())
          }
          Button(t(action(assistant.state))) { isOpen = true }
            .buttonStyle(SoftButton()).disabled(assistant.state == nil)
          if assistant.state?.settings == nil, let server = assistant.state?.server,
            server.agreedAt != nil
          {
            Button(t("assistant.stopServer")) { stop(server.host) }.buttonStyle(SoftButton())
          }
        }
        .card()
        .animation(TupaTokens.Motion.morph, value: assistant.state)
        .task { await assistant.update() }
        .animation(TupaTokens.Motion.morph, value: problem)
        .sheet(isPresented: $isOpen) { AssistantSetUp(t: t) }
        .sheet(item: $offer) { AgreementSheet(t: t, offer: $0) }
      }
    }

    private func stop(_ host: String) {
      problem = nil
      Task {
        do { try await assistant?.agree(false, host: host) } catch {
          problem = t(
            error is AssistantRefusal ? "assistant.failures.failed" : "assistant.offline")
        }
      }
    }

    private func detail(_ state: AssistantState?) -> String {
      if let settings = state?.settings {
        let company = settings.provider.company ?? settings.host
        return t("assistant.on", ["model": settings.model, "host": company])
          + t("assistant.where")
      }
      if let server = state?.server, server.agreedAt != nil {
        return t("assistant.onServer", ["company": server.company ?? server.host])
          + t("assistant.where")
      }
      if let offer = state?.asks { return t("assistant.offered", ["company": offer.company]) }
      return t("assistant.off")
    }
    private func action(_ state: AssistantState?) -> String {
      if state?.settings != nil { return "assistant.change" }
      return state?.server?.agreedAt == nil && state?.offer == nil
        ? "assistant.setUp" : "assistant.ownKey"
    }
  }

  /// Choosing who answers. Nothing is saved before the provider has accepted the key.
  struct AssistantSetUp: View {
    let t: Messages
    @Environment(Assistant.self) private var assistant: Assistant?
    @Environment(\.dismiss) private var dismiss
    @State private var provider = AssistantProvider.anthropic
    @State private var key = ""
    @State private var address = ""
    @State private var problem: String?
    @State private var told = 0
    @State private var checking = false
    @State private var saved = 0
    private enum Field { case address, key }
    @FocusState private var field: Field?

    private var settings: AssistantSettings? { assistant?.state?.settings }
    private var isSaved: Bool { settings?.provider == provider }
    private var isOwn: Bool { provider == .own }

    var body: some View {
      GlassSheet(t("assistant.title"), close: t("common.close")) {
        Form {
          Section {
            Picker(t("assistant.provider"), selection: $provider) {
              ForEach(AssistantProvider.allCases.filter { offers($0) }, id: \.self) {
                Text(t("assistant.providers.\($0.rawValue)")).tag($0)
              }
            }
            if isOwn {
              TextField(
                t("assistant.address"), text: $address,
                prompt: Text(verbatim: "http://127.0.0.1:11434").foregroundStyle(Color.muted)
              )
              .keyboardType(.URL).focused($field, equals: .address)
              .accessibilityLabel(t("assistant.address"))
            }
            SecureField(keyLabel, text: $key, prompt: Text(keyLabel).foregroundStyle(Color.muted))
              .focused($field, equals: .key).accessibilityLabel(keyLabel)
          } header: {
            Text(
              t(
                assistant?.state?.server == nil && assistant?.state?.offer == nil
                  ? "assistant.setUpIntro" : "assistant.ownKeyIntro")
            )
            .font(tupaFont(16, relativeTo: .callout)).foregroundStyle(.muted).textCase(nil)
            .padding(.bottom, 14)
          } footer: {
            VStack(alignment: .leading, spacing: 8) {
              Text(explanation).fixedSize(horizontal: false, vertical: true)
              if let page = provider.keys {
                Link(t("assistant.getKey"), destination: page)
                  .font(tupaFont(16, .semibold, relativeTo: .callout)).foregroundStyle(.ink)
                  .frame(minHeight: 44)
              }
            }
            .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
            .padding(.top, 6)
          }
          .listRowBackground(Rectangle().fill(.formField))
          .textInputAutocapitalization(.never).autocorrectionDisabled()

          Section {
            Button(t(checking ? "assistant.checking" : checks), action: check)
              .buttonStyle(PrimaryButton())
              .disabled(checking || !isComplete)
              .listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
          }
          if isSaved, let settings {
            ModelChoice(t: t, settings: settings) { tell($0) }
            Section {
              HoldButton(t("assistant.turnOff"), action: turnOff)
                .listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
            } footer: {
              Text(t("assistant.turnOffHint")).font(tupaFont(14, relativeTo: .footnote))
                .foregroundStyle(.muted).padding(.top, 6)
            }
          }
        }
        .scrollContentBackground(.hidden)
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) { FormProblem(problem: $problem, told: told) }
        .animation(TupaTokens.Motion.morph, value: problem)
        .animation(TupaTokens.Motion.morph, value: provider)
        .animation(TupaTokens.Motion.morph, value: settings)
      }
      .sensoryFeedback(.success, trigger: saved)
      .onAppear {
        guard let settings else { return }
        (provider, address) = (settings.provider, settings.endpoint ?? "")
      }
    }

    private func offers(_ provider: AssistantProvider) -> Bool {
      // Only the owner of the server may enter an address that it opens.
      provider != .own || assistant?.state?.ownAddress == true || settings?.provider == .own
    }
    private var keyLabel: String {
      if isSaved, settings?.hasKey == true { return t("assistant.keySaved") }
      return t(isOwn ? "assistant.keyOptional" : "assistant.key")
    }
    private var explanation: String {
      guard let host = provider.host, let company = provider.company else {
        return t("assistant.addressHint")
      }
      return t("assistant.goesTo", ["company": company, "host": host]) + t("assistant.bills")
    }
    private var checks: String { isOwn ? "assistant.check" : "assistant.agreeKey" }
    private func clean(_ text: String) -> String {
      text.trimmingCharacters(in: .whitespacesAndNewlines)
    }
    private var isComplete: Bool { !clean(isOwn ? address : key).isEmpty }

    private func check() {
      guard let assistant else { return }
      checking = true
      Task {
        do {
          try await assistant.save(
            provider, key: clean(key).isEmpty ? nil : clean(key),
            endpoint: isOwn ? clean(address) : nil)
          key = ""
          // The keyboard would cover the models that appear now.
          field = nil
          saved += 1
        } catch { tell(error) }
        checking = false
      }
    }

    private func turnOff() {
      Task {
        do {
          try await assistant?.turnOff()
          dismiss()
        } catch { tell(error) }
      }
    }

    private func tell(_ error: any Error) {
      switch (error as? AssistantRefusal)?.code {
      case nil: problem = t("assistant.offline")
      case "invalid_endpoint": problem = t("assistant.badAddress")
      case "model_missing": problem = t("assistant.noModels")
      case let code?:
        let known = AssistantFailure(rawValue: code) ?? .failed
        problem = t("assistant.failures.\(known.rawValue)")
      }
      told += 1
    }
  }

  /// Most people leave it to Tupa. Whoever wants to can use one model, or one for each kind of work.
  private struct ModelChoice: View {
    let t: Messages
    let settings: AssistantSettings
    let fail: (any Error) -> Void
    @Environment(Assistant.self) private var assistant: Assistant?
    @State private var offer: AssistantModels?
    /// Someone wants one for each kind of work, and may not have chosen any yet.
    @State private var opened = false

    private enum Way: Hashable {
      case automatic, each
      case one(String)
    }

    private var names: [String?] { AssistantTier.allCases.map { settings.models[$0.rawValue] } }
    private var way: Way {
      if opened { return .each }
      guard let first = names[0], names.allSatisfy({ $0 == first }) else {
        return names.contains { $0 != nil } ? .each : .automatic
      }
      return .one(first)
    }
    private var all: [String] {
      var seen: Set<String> = []
      return (names.compactMap(\.self) + (offer?.items ?? [])).filter { seen.insert($0).inserted }
    }

    var body: some View {
      Section {
        Picker(t("assistant.model"), selection: Binding(get: { way }, set: choose)) {
          Text(t("assistant.automatic")).tag(Way.automatic)
          Text(t("assistant.eachKind")).tag(Way.each)
          ForEach(all, id: \.self) { Text($0).tag(Way.one($0)) }
        }
        if way == .each {
          ForEach(AssistantTier.allCases, id: \.self) { tier in
            Picker(selection: chosen(tier)) {
              Text(recommended(tier)).tag(String?.none)
              ForEach(all, id: \.self) { Text($0).tag(Optional($0)) }
            } label: {
              VStack(alignment: .leading, spacing: 2) {
                Text(t("assistant.tiers.\(tier.rawValue).name"))
                Text(t("assistant.tiers.\(tier.rawValue).hint"))
                  .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
              }
            }
          }
        }
      }
      .listRowBackground(Rectangle().fill(.formField))
      .task(id: settings.host) { offer = try? await assistant?.models() }
    }

    private func recommended(_ tier: AssistantTier) -> String {
      guard let model = offer?.recommended[tier.rawValue] else { return t("assistant.automatic") }
      return t("assistant.chosenByTupa", ["model": model])
    }
    private func choose(_ way: Way) {
      withAnimation(TupaTokens.Motion.morph) { opened = way == .each }
      switch way {
      case .automatic: save([:])
      case .each: break
      case .one(let model):
        save(Dictionary(uniqueKeysWithValues: AssistantTier.allCases.map { ($0.rawValue, model) }))
      }
    }
    private func chosen(_ tier: AssistantTier) -> Binding<String?> {
      Binding {
        settings.models[tier.rawValue]
      } set: { model in
        opened = true
        var models = settings.models
        models[tier.rawValue] = model
        save(models)
      }
    }
    private func save(_ models: [String: String]) {
      Task {
        do { try await assistant?.save(settings.provider, models: models) } catch { fail(error) }
      }
    }
  }
#endif
