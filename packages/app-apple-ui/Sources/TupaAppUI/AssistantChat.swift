#if os(iOS)
  import SwiftUI
  import TupaAssistant
  import TupaMessages
  import TupaTokens
  import TupaUI

  /// The way to the assistant, before the person at the top right of every app. It is not there until
  /// the assistant can answer. `onSaved` runs after something it suggested was saved or undone.
  public struct AssistantButton: View {
    let t: Messages
    let onSaved: @MainActor () -> Void
    @State private var isOpen = false
    @Environment(Assistant.self) private var assistant: Assistant?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    public init(_ messages: Messages, onSaved: @escaping @MainActor () -> Void) {
      (t, self.onSaved) = (messages, onSaved)
    }

    public var body: some View {
      ZStack {
        if assistant?.isReady == true {
          Button {
            isOpen = true
          } label: {
            // As high as the person beside it, so the page stays where it is when it appears.
            WatchfulFace().frame(width: 48, height: 44).contentShape(.rect)
          }
          .buttonStyle(PressButton())
          .accessibilityLabel(t("assistant.title"))
          .transition(reduceMotion ? .opacity : .scale(scale: 0.6).combined(with: .opacity))
        }
      }
      .animation(TupaTokens.Motion.morph, value: assistant?.isReady)
      .sheet(isPresented: $isOpen) {
        // The page below may be full of photos.
        AssistantSheet(t, onSaved: onSaved).coversPicture()
      }
    }
  }

  /// One conversation in a sheet, over whatever the person was doing.
  struct AssistantSheet: View {
    let t: Messages
    let onSaved: @MainActor () -> Void
    @Environment(Assistant.self) private var assistant: Assistant?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var draft = ""
    @State private var showsEarlier = false
    @State private var showsSettings = false
    @State private var position = ScrollPosition(edge: .bottom)
    @State private var asked = 0
    /// Until someone scrolls away from the end to read something else.
    @State private var follows = true
    @FocusState private var writes: Bool
    @State private var voice = Dictation(locale: .current)
    /// What stood there before someone spoke.
    @State private var typed = ""
    @Environment(\.dismiss) private var dismiss

    init(_ messages: Messages, onSaved: @escaping @MainActor () -> Void) {
      (t, self.onSaved) = (messages, onSaved)
    }

    var body: some View {
      GlassSheet(title, close: t("common.close")) {
        if let assistant, let offer = assistant.state?.asks {
          AgreementPage(t: t, offer: offer, onAgreed: {}, onLater: { dismiss() })
        } else if let assistant {
          ScrollView {
            VStack(alignment: .leading, spacing: 22) {
              if assistant.isLoading {
                quiet(t("assistant.loading"))
              } else if assistant.messages.isEmpty {
                start
              } else {
                conversation(assistant)
              }
            }
            .frame(maxWidth: 640, alignment: .leading).frame(maxWidth: .infinity)
            .padding(.horizontal, 20).padding(.top, 8).padding(.bottom, 20)
          }
          .scrollPosition($position)
          // It follows the answer while someone reads its end, and stays where they scrolled to.
          .defaultScrollAnchor(.top, for: .alignment)
          .defaultScrollAnchor(assistant.messages.isEmpty ? .top : .bottom, for: .initialOffset)
          .defaultScrollAnchor(assistant.messages.isEmpty ? .top : .bottom, for: .sizeChanges)
          .scrollDismissesKeyboard(.interactively)
          // The anchors above do not follow an answer that fits at first and then grows longer.
          .onScrollPhaseChange { before, now, context in
            guard now == .idle, before == .interacting || before == .decelerating else { return }
            let sight = context.geometry
            follows =
              sight.visibleRect.maxY >= sight.contentSize.height + sight.contentInsets.bottom - 40
          }
          .onScrollGeometryChange(for: CGFloat.self) {
            $0.contentSize.height
          } action: { before, now in
            if now > before, !assistant.messages.isEmpty { toEnd() }
          }
          // The keyboard takes room from the end, also from the ideas of the first page.
          .onScrollGeometryChange(for: CGFloat.self) {
            $0.containerSize.height
          } action: { before, now in
            if now < before, writes { toEnd() }
          }
          .onChange(of: assistant.messages.count) { toEnd() }
          .onChange(of: assistant.isRunning) { toEnd() }
          .scrolls(above: composer(assistant))
        }
      }
      .task { await assistant?.update() }
      .onChange(of: voice.text) {
        guard !voice.text.isEmpty else { return }
        draft = [typed, voice.text].filter { !$0.isEmpty }.joined(separator: " ")
      }
      // Typing ends what was said, so late words don't replace it.
      .onChange(of: draft) { if writes { voice.cancel() } }
      .onDisappear { voice.cancel() }
      .sheet(isPresented: $showsEarlier) { EarlierConversations(t: t) }
      .sheet(isPresented: $showsSettings) { AssistantSetUp(t: t) }
      .onChange(of: assistant?.refusal) { _, refusal in
        // Someone took the key away on another device, or no longer agrees to the server's model.
        guard refusal == .off else { return }
        Task {
          await assistant?.update()
          if assistant?.state?.asks == nil { showsSettings = true }
        }
      }
    }

    private var title: String {
      guard let offer = assistant?.state?.asks else { return t("assistant.title") }
      return t("assistant.agree.title", ["company": offer.company])
    }

    private func quiet(_ words: String) -> some View {
      Text(words).font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
    }

    private func toEnd() {
      guard follows else { return }
      withAnimation(reduceMotion ? nil : TupaTokens.Motion.morph) { position.scrollTo(edge: .bottom) }
    }

    // MARK: Nothing asked yet

    private var start: some View {
      VStack(alignment: .leading, spacing: 10) {
        // The drawing keeps some room around the face, which starts where the words do.
        WatchfulFace(size: 60).padding(.bottom, 6).padding(.leading, -4)
        Text(t("assistant.intro")).foregroundStyle(.muted)
          .fixedSize(horizontal: false, vertical: true).padding(.bottom, 10)
        let place = assistant?.app == "trip" ? "trip" : "other"
        ForEach(["one", "two", "three"], id: \.self) { number in
          let idea = t("assistant.ideas.\(place).\(number)")
          Button {
            // Nobody writes now, so the answer gets the whole page.
            writes = false
            voice.cancel()
            ask(idea)
          } label: {
            // Large text takes two lines, which keep away from the edge.
            Text(idea).multilineTextAlignment(.leading).padding(.vertical, 8)
          }
          .buttonStyle(SoftButton())
        }
      }
      .padding(.top, 12)
    }

    // MARK: Questions and answers

    @ViewBuilder private func conversation(_ assistant: Assistant) -> some View {
      let newest = assistant.messages.flatMap(\.parts).last {
        if case .changes = $0 { true } else { false }
      }
      ForEach(Array(assistant.messages.enumerated()), id: \.offset) { index, message in
        if message.isQuestion {
          Question(words: words(message), you: t("assistant.you"))
        } else {
          let isLast = index == assistant.messages.count - 1
          Answer(
            t: t, message: message, newest: newest,
            again: isLast && index > 0 ? { ask(words(assistant.messages[index - 1])) } : nil,
            settings: { showsSettings = true }, onSaved: onSaved)
        }
      }
    }

    private func words(_ message: AssistantMessage) -> String {
      message.parts.map { if case .text(let text) = $0 { text } else { "" } }.joined()
    }

    // MARK: Writing

    private func composer(_ assistant: Assistant) -> some View {
      VStack(alignment: .leading, spacing: 8) {
        if let refusal = assistant.refusal, refusal != .off {
          Text(t(reason(refusal))).font(tupaFont(15, relativeTo: .subheadline))
            .foregroundStyle(.danger).fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, 18).padding(.vertical, 10)
            .onGlass(.regular, in: .rect(cornerRadius: 20))
            .transition(.opacity)
        }
        if let heard {
          Text(heard).font(tupaFont(15, relativeTo: .subheadline))
            .foregroundStyle(voice.phase == .listening || voice.phase == .asking ? .muted : .danger)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, 18).padding(.vertical, 10)
            .onGlass(.regular, in: .rect(cornerRadius: 20))
            .transition(.opacity)
        }
        HStack(alignment: .bottom, spacing: 4) {
          ZStack(alignment: .topLeading) {
            // The prompt of a field never takes a second line, which large text needs.
            Text(t("assistant.ask")).foregroundStyle(.muted)
              .fixedSize(horizontal: false, vertical: true)
              .opacity(draft.isEmpty ? 1 : 0)
              .accessibilityHidden(true)
            TextField(t("assistant.ask"), text: $draft, prompt: Text(verbatim: ""), axis: .vertical)
              .lineLimit(1...6)
              .focused($writes)
              .disabled(listening)
              .accessibilityLabel(t("assistant.ask"))
          }
          .padding(.vertical, 13).padding(.leading, 20)
          // The field itself is only as high as what is in it.
          .contentShape(.rect)
          .onTapGesture { writes = true }
          if voice.able { microphone }
          Group {
            if assistant.isRunning {
              Button {
                assistant.stop()
              } label: {
                // A square, as every player has it.
                RoundedRectangle(cornerRadius: 3).frame(width: 14, height: 14)
                  .frame(width: 26, height: 26)
              }
              .accessibilityLabel(t("assistant.stop"))
              .tint(.ink)
            } else {
              Button {
                ask(draft)
              } label: {
                IconLabel(t("assistant.send"), .arrowUp, size: 26)
                  .foregroundStyle(isEmpty ? .muted : .onInk)
              }
              .waits(isEmpty)
              .disabled(isEmpty || assistant.isLoading)
            }
          }
          .foregroundStyle(.onInk)
          .buttonStyle(.glassProminent).buttonBorderShape(.circle)
          .padding(5)
        }
        .onGlass(.regular.interactive(), in: .rect(cornerRadius: 26, style: .continuous))
        below(assistant)
      }
      .frame(maxWidth: 640).frame(maxWidth: .infinity)
      .padding(.horizontal, 14).padding(.bottom, 2)
      .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: assistant.refusal)
      .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: voice.phase)
      .sensoryFeedback(.selection, trigger: asked)
    }

    private var listening: Bool { voice.phase == .asking || voice.phase == .listening }

    /// The same button as beside the line that adds something to an app.
    private var microphone: some View {
      Button {
        if listening { return voice.stop() }
        writes = false
        typed = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        Task { await voice.start() }
      } label: {
        ZStack {
          TupaIconView(.mic).frame(width: 24, height: 24)
            .scaleEffect(listening ? 0.3 : 1).opacity(listening ? 0 : 1)
          RoundedRectangle(cornerRadius: 4).frame(width: 14, height: 14)
            .scaleEffect(listening ? 1 : 0.3).opacity(listening ? 1 : 0)
        }
        .foregroundStyle(listening ? .onInk : .ink)
        .frame(width: 40, height: 40)
        .background(listening ? AnyShapeStyle(.ink) : AnyShapeStyle(.clear), in: .circle)
        .frame(width: 44, height: 48).contentShape(.rect)
        .animation(reduceMotion ? nil : TupaTokens.Motion.lift, value: listening)
      }
      .buttonStyle(.plain)
      .accessibilityLabel(t(listening ? "voice.stop" : "voice.listen"))
    }

    /// What the voice has to say.
    private var heard: String? {
      switch voice.phase {
      case .idle: nil
      case .asking: t("voice.phone.asking")
      case .listening: t("voice.state.listening")
      case .failed: t("voice.state.unheard")
      case .refused: t("voice.phone.refused")
      }
    }

    /// The other conversations, a new one, and the model of an own key, as on the web.
    private func below(_ assistant: Assistant) -> some View {
      // Only a model that the person chose. Who runs the one of the server stands where they agreed to
      // it, and in the settings.
      let model = assistant.state?.settings?.model
      return HStack(spacing: 0) {
        // These two stay whole. A long name of a model gives way.
        Button(t("assistant.earlier")) {
          follows = true
          showsEarlier = true
        }
        .fixedSize().padding(.trailing, 22)
        if model == nil { Spacer(minLength: 0) }
        Button(t("assistant.fresh")) {
          follows = true
          withAnimation(reduceMotion ? nil : TupaTokens.Motion.morph) { assistant.startAgain() }
        }
        .disabled(assistant.messages.isEmpty)
        .opacity(assistant.messages.isEmpty ? 0.4 : 1)
        .fixedSize()
        if let model {
          Spacer(minLength: 16)
          Button {
            showsSettings = true
          } label: {
            Text(model).truncationMode(.middle)
          }
          .accessibilityLabel("\(t("assistant.openSettings")): \(model)")
        }
      }
      .lineLimit(1)
      .buttonStyle(QuietButton())
      .dynamicTypeSize(...DynamicTypeSize.accessibility1)
      .padding(.horizontal, 8)
    }

    private var isEmpty: Bool { draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    private func reason(_ refusal: Assistant.Refusal) -> String {
      switch refusal {
      case .offline: "assistant.offline"
      case .busy: "assistant.busyElsewhere"
      case .full: "assistant.full"
      case .limited: "assistant.limited"
      case .off, .failed: "assistant.failures.failed"
      }
    }

    private func ask(_ words: String) {
      let wanted = words.trimmingCharacters(in: .whitespacesAndNewlines)
      guard let assistant, !wanted.isEmpty, !assistant.isRunning else { return }
      asked += 1
      follows = true
      // What stands there is what is sent, and later words would begin the next question.
      voice.cancel()
      draft = ""
      Task {
        // Whoever leaves the app for a moment still gets the answer.
        let time = UIApplication.shared.beginBackgroundTask()
        let accepted = await assistant.ask(wanted)
        UIApplication.shared.endBackgroundTask(time)
        // What was typed is not lost, unless something else is there by now.
        if !accepted, draft.isEmpty { draft = wanted }
      }
    }
  }

  private struct Question: View {
    let words: String
    let you: String
    var body: some View {
      Text(words)
        .padding(.horizontal, 16).padding(.vertical, 10)
        .background(.field, in: .rect(cornerRadius: 22, style: .continuous))
        .textSelection(.enabled)
        .frame(maxWidth: .infinity, alignment: .trailing)
        .padding(.leading, 44)
        .accessibilityLabel("\(you): \(words)")
    }
  }

  private struct Answer: View {
    let t: Messages
    let message: AssistantMessage
    let newest: AssistantPart?
    let again: (() -> Void)?
    let settings: () -> Void
    let onSaved: @MainActor () -> Void
    @Environment(Assistant.self) private var assistant: Assistant?
    @Environment(\.locale) private var locale

    private var isRunning: Bool { message.state == .running }

    var body: some View {
      let shown = shownParts(message.parts)
      VStack(alignment: .leading, spacing: 14) {
        ForEach(Array(shown.enumerated()), id: \.offset) { _, part in
          switch part {
          case .text(let text): RichText(text: text)
          case .changes(let id): ChangeSetCard(t: t, id: id, newest: newest, onSaved: onSaved)
          case .tools(let proposes, let busy, let ok):
            quiet(tools(proposes: proposes, busy: busy && isRunning, ok: ok))
          }
        }
        if waits(shown.last) { Thinking(t: t) }
        if message.state == .stopped { quiet(t("assistant.stopped")) }
        if message.state == .failed { failure }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func waits(_ last: ShownPart?) -> Bool {
      guard isRunning else { return false }
      switch last {
      case .text: return false
      case .tools(_, let busy, _): return !busy
      default: return true
      }
    }

    private func tools(proposes: Bool, busy: Bool, ok: Bool) -> String {
      if busy { return t(proposes ? "assistant.preparing" : "assistant.looking") }
      if !proposes { return t("assistant.looked") }
      return t(ok ? "assistant.prepared" : "assistant.notPrepared")
    }

    private func quiet(_ words: String) -> some View {
      Text(words).font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
        .fixedSize(horizontal: false, vertical: true)
    }

    private var failure: some View {
      let why = message.failure ?? .failed
      return VStack(alignment: .leading, spacing: 12) {
        Text(explanation(why)).fixedSize(horizontal: false, vertical: true)
        if let again, why != .declined {
          Button(
            t(
              why == .usedUp
                ? "assistant.ownKey" : why.needsSettings ? "assistant.openSettings" : "assistant.again"
            ), action: why.needsSettings ? settings : again
          )
          .buttonStyle(SoftButton())
        }
      }
    }

    private func explanation(_ why: AssistantFailure) -> String {
      let words = t("assistant.failures.\(why.rawValue)")
      guard why == .usedUp, again != nil, let renews = assistant?.state?.server?.renews else {
        return words
      }
      let time = renews.formatted(Date.FormatStyle(date: .omitted, time: .shortened, locale: locale))
      return words + t("assistant.renews", ["time": time])
    }
  }

  /// Counts after a moment, so a long thought does not look like a broken page.
  private struct Thinking: View {
    let t: Messages
    @State private var began = Date.now
    var body: some View {
      TimelineView(.periodic(from: began, by: 1)) { clock in
        let seconds = Int(clock.date.timeIntervalSince(began))
        HStack(spacing: 10) {
          AssistantFace(busy: true, size: 28)
          Text(
            seconds < 3 ? t("assistant.thinking") : t("assistant.seconds", ["count": seconds])
          )
          .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted).monospacedDigit()
        }
      }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(t("assistant.thinking"))
    }
  }

  private struct RichText: View {
    let text: String
    var body: some View {
      VStack(alignment: .leading, spacing: 10) {
        ForEach(Array(textBlocks(text).enumerated()), id: \.offset) { _, block in
          VStack(alignment: .leading, spacing: block.isList ? 6 : 0) {
            ForEach(Array(block.lines.enumerated()), id: \.offset) { index, line in
              if block.isList {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                  Text(block.start.map { "\($0 + index)." } ?? "•").monospacedDigit()
                    .foregroundStyle(.muted)
                  words(line)
                }
              } else {
                words(line)
              }
            }
          }
        }
      }
      .textSelection(.enabled)
    }
    private func words(_ line: String) -> some View {
      var styled = styledLine(line)
      // Links have the color of the words, so a line shows them.
      for run in styled.runs where run.link != nil { styled[run.range].underlineStyle = .single }
      return Text(styled).lineSpacing(3).fixedSize(horizontal: false, vertical: true)
    }
  }

  /// What the assistant suggests, line by line. Only the button here saves it.
  private struct ChangeSetCard: View {
    let t: Messages
    let id: String
    let newest: AssistantPart?
    let onSaved: @MainActor () -> Void
    @Environment(Assistant.self) private var assistant: Assistant?
    @Environment(\.locale) private var locale
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var set: ChangeSet?
    @State private var problem: String?
    @State private var busy: Assistant.Decision?
    @State private var showsAll = false
    @State private var decided = 0
    private let few = 5
    /// What leaves makes room at once, so that no words lie on other words.
    private let turn = AnyTransition.asymmetric(insertion: .opacity, removal: .identity)

    var body: some View {
      VStack(spacing: 0) {
        // Nothing stands here before there is something to read, or the page would jump twice.
        if set != nil || problem != nil { card }
      }
      // A newer suggestion may have taken the place of this one.
      .task(id: newest) { await load() }
    }

    private var card: some View {
      VStack(alignment: .leading, spacing: 14) {
        if let set {
          Text(set.title).font(tupaFont(20, .bold, relativeTo: .title3))
            .accessibilityAddTraits(.isHeader)
          lines(set)
          Text(problem ?? t(set.status == "proposed" ? "assistant.waiting" : status(set)))
            .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
            .contentTransition(.opacity)
          buttons(set)
        } else {
          Text(problem ?? "").foregroundStyle(.muted)
        }
      }
      .fixedSize(horizontal: false, vertical: true)
      // New lines wait inside the card until it has grown.
      .clipShape(Rectangle().inset(by: -16))
      .card()
      .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: set)
      .sensoryFeedback(.success, trigger: decided)
    }

    private func status(_ set: ChangeSet) -> String { "assistant.status.\(set.status)" }

    private func lines(_ set: ChangeSet) -> some View {
      let shown = showsAll || set.items.count <= few + 1 ? set.items : Array(set.items.prefix(few))
      // One word in front of every line only matters when the lines do different things.
      let isMixed = set.items.contains { $0.action != "create" }
      return VStack(alignment: .leading, spacing: 12) {
        ForEach(Array(shown.enumerated()), id: \.offset) { _, item in
          VStack(alignment: .leading, spacing: 2) {
            if isMixed { small(t("assistant.action.\(item.action)")) }
            // A new trip has the name that stands above already.
            if item.title != set.title || item.detail == nil { Text(item.title) }
            if let detail = item.detail {
              small(readable(detail))
            } else if item.type == "tupa.participant" {
              small(t("assistant.person"))
            }
          }
          .accessibilityElement(children: .combine)
        }
        if shown.count < set.items.count {
          Button(t("assistant.more", ["count": set.items.count - shown.count])) {
            withAnimation(reduceMotion ? nil : TupaTokens.Motion.morph) { showsAll = true }
          }
          .buttonStyle(QuietButton())
          .transition(turn)
        }
      }
      .foregroundStyle(["proposed", "applied"].contains(set.status) ? .ink : .muted)
    }

    private func small(_ words: String) -> some View {
      Text(words).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
    }

    /// The server writes 2027-02-13 and 15:30. People read them in their own way.
    private func readable(_ detail: String) -> String {
      detail.replacing(/\b(\d{4})-(\d\d)-(\d\d)\b/) { found in
        let parts = DateComponents(
          calendar: .init(identifier: .gregorian), year: Int(found.1), month: Int(found.2),
          day: Int(found.3), hour: 12)
        guard let date = parts.date else { return String(found.0) }
        return date.formatted(
          Date.FormatStyle(locale: locale).weekday(.abbreviated).month(.abbreviated).day())
      }
      .replacing(/\b([01]\d|2[0-3]):([0-5]\d)\b/) { found in
        let parts = DateComponents(
          calendar: .init(identifier: .gregorian), year: 2027, month: 1, day: 15,
          hour: Int(found.1), minute: Int(found.2))
        guard let date = parts.date else { return String(found.0) }
        return date.formatted(Date.FormatStyle(locale: locale).hour().minute())
      }
    }

    @ViewBuilder private func buttons(_ set: ChangeSet) -> some View {
      // Large text puts them below each other.
      let row = typeSize.isAccessibilitySize
        ? AnyLayout(VStackLayout(spacing: 10)) : AnyLayout(HStackLayout(spacing: 10))
      switch set.status {
      case "proposed":
        row {
          Button {
            decide(.dismiss)
          } label: {
            // As high as the button beside it, and as wide as the one below it.
            Text(t("assistant.dismiss"))
              .frame(maxWidth: typeSize.isAccessibilitySize ? .infinity : nil)
              .frame(minHeight: TupaTokens.Size.control + 4)
          }
          .buttonStyle(SoftButton())
          Button(t(busy == .apply ? "assistant.accepting" : "assistant.accept")) { decide(.apply) }
            .buttonStyle(PrimaryButton())
        }
        .disabled(busy != nil)
        .transition(turn)
      case "applied":
        Button(t(busy == .undo ? "assistant.undoing" : "assistant.undo")) { decide(.undo) }
          .buttonStyle(SoftButton()).disabled(busy != nil)
          .transition(turn)
      default: EmptyView()
      }
    }

    private func load() async {
      guard let assistant else { return }
      do {
        var found = try await assistant.changes(id)
        if found.items.isEmpty, let set { found.items = set.items }
        (set, problem) = (found, nil)
      } catch is CancellationError {
      } catch {
        guard set == nil else { return }
        let isGone = (error as? AssistantRefusal)?.status == 404
        problem = t(isGone ? "assistant.gone" : "assistant.offline")
      }
    }

    private func decide(_ decision: Assistant.Decision) {
      guard let assistant, let current = set else { return }
      (busy, problem) = (decision, nil)
      Task {
        do {
          set = try await assistant.decide(decision, current)
          if decision != .dismiss {
            decided += 1
            onSaved()
          }
        } catch let refused as AssistantRefusal {
          problem =
            refused.code == "changed_since"
            ? t(decision == .undo ? "assistant.changedUndo" : "assistant.changedSince")
            : t("assistant.changeFailed")
          // Another device may have decided already.
          if let now = try? await assistant.changes(id), now.status != current.status { set = now }
        } catch { problem = t("assistant.offline") }
        busy = nil
      }
    }
  }

  private struct EarlierConversations: View {
    let t: Messages
    @Environment(Assistant.self) private var assistant: Assistant?
    @Environment(\.dismiss) private var dismiss
    @Environment(\.locale) private var locale
    @State private var items: [ConversationSummary]?
    @State private var failed = false
    @State private var removing: String?

    var body: some View {
      GlassSheet(t("assistant.earlier"), close: t("common.close")) {
        ScrollView {
          LazyVStack(alignment: .leading, spacing: 0) {
            if failed || items?.isEmpty != false {
              Text(
                t(
                  failed
                    ? "assistant.offline"
                    : items == nil ? "assistant.loading" : "assistant.noConversations")
              )
              .foregroundStyle(.muted).padding(.vertical, 12)
            }
            ForEach(items ?? []) { row($0) }
          }
          .frame(maxWidth: 640).frame(maxWidth: .infinity)
          .padding(.horizontal, 20).padding(.top, 4).padding(.bottom, 24)
        }
      }
      .task {
        do { items = try await assistant?.conversations() } catch { failed = true }
      }
    }

    private func row(_ item: ConversationSummary) -> some View {
      HStack(spacing: 8) {
        Button {
          dismiss()
          Task { await assistant?.open(item.id) }
        } label: {
          VStack(alignment: .leading, spacing: 2) {
            Text(item.title).lineLimit(1)
            if let day = item.updated {
              Text(day.formatted(Date.FormatStyle(locale: locale).month(.abbreviated).day().hour().minute()))
                .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
            }
          }
        }
        .buttonStyle(RowButton())
        if removing == item.id {
          HoldButton(t("assistant.removeHold"), small: true) { remove(item) }.transition(.opacity)
        } else {
          Button {
            removing = item.id
          } label: {
            IconLabel("\(t("assistant.remove")): \(item.title)", .trash, size: 24)
              .frame(width: 44, height: 44).contentShape(.rect)
          }
          .foregroundStyle(.muted)
          // The icon ends where the page ends, and the finger keeps its room.
          .padding(.trailing, -12)
          .transition(.opacity)
        }
      }
      .frame(minHeight: 64)
      .animation(TupaTokens.Motion.morph, value: removing)
    }

    private func remove(_ item: ConversationSummary) {
      Task {
        do {
          try await assistant?.delete(item.id)
          withAnimation(TupaTokens.Motion.morph) { items?.removeAll { $0.id == item.id } }
          failed = false
        } catch { failed = true }
      }
    }
  }
#endif
