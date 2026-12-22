import SwiftUI
import TripCore
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI

/// One line, written or said, becomes a plan, an idea or an expense. It shows what it understood.
struct SaySheet: View {
  let plan: TripPlan
  /// The day that a plan without one goes to.
  let inView: Day?
  @Environment(RecordStore.self) private var store
  @Environment(Router.self) private var router
  @Environment(Toasts.self) private var toasts
  @Environment(\.dismiss) private var dismiss
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var text = ""
  /// What was there before someone spoke.
  @State private var before = ""
  @State private var voice: Dictation
  @State private var example = 0
  @FocusState private var typing: Bool

  init(plan: TripPlan, day: Day?) {
    (self.plan, inView) = (plan, day)
    _voice = State(initialValue: Dictation(locale: formats.clocks))
  }

  private var examples: [String] { t("say.examples").split(separator: "|").map(String.init) }
  private var draft: Draft? { readSentence(text, context) }
  private var said: String {
    [before, voice.text].filter { !$0.isEmpty }.joined(separator: " ")
  }
  private var context: SentenceContext {
    let me = plan.me ?? plan.people.first
    let order = DateFormatter.dateFormat(
      fromTemplate: "Md", options: 0, locale: formats.clocks)
    return SentenceContext(
      today: Date.now.day(in: plan.timeZone), startDay: plan.details.startDay,
      endDay: plan.details.endDay, currency: plan.details.currency ?? preferences.homeCurrency,
      people: ([me].compactMap(\.self) + plan.people.filter { $0.id != me?.id })
        .map { .init(id: $0.id, name: $0.name) },
      monthFirst: order?.first == "M")
  }

  var body: some View {
    let draft = draft
    GlassSheet(t("say.title"), close: t("common.close")) {
      ScrollView {
        VStack(alignment: .leading, spacing: 14) {
          HStack(alignment: .bottom, spacing: 12) {
            field
            if voice.able { microphone }
          }
          if let status {
            Text(status).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
              .transition(.opacity)
          }
          if let draft {
            Understood(plan: plan, draft: draft, day: day(of: draft)) { change(draft) }
              .transition(.opacity.combined(with: .offset(y: reduceMotion ? 0 : 8)))
          }
        }
        .padding(.horizontal, 20).padding(.top, 4).padding(.bottom, 20)
        .animation(TupaTokens.Motion.morph, value: draft == nil)
        .animation(TupaTokens.Motion.morph, value: voice.phase)
      }
      .scrollBounceBehavior(.basedOnSize)
      .scrolls(
        above: Button(t("common.add")) { save(draft) }
          .buttonStyle(PrimaryButton()).waits(draft == nil)
          .padding(.horizontal, 20).padding(.top, 4).padding(.bottom, 8))
    }
    .presentationDetents([.medium, .large])
    .onAppear { typing = true }
    .onDisappear { voice.cancel() }
    .onChange(of: voice.text) {
      if !voice.text.isEmpty { text = said }
    }
    .sensoryFeedback(.selection, trigger: voice.phase == .listening)
    .task(id: text.isEmpty) {
      while text.isEmpty, !Task.isCancelled {
        try? await Task.sleep(for: .seconds(3))
        if !Task.isCancelled { withAnimation(.easeInOut(duration: 0.35)) { example += 1 } }
      }
    }
  }

  private var field: some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(t("say.label")).font(tupaFont(13, relativeTo: .caption)).foregroundStyle(.muted)
        .accessibilityHidden(true)
      TextField("", text: $text, axis: .vertical)
        .accessibilityLabel(t("say.label"))
        .accessibilityHint(examples[0])
        .lineLimit(1...4).focused($typing).submitLabel(.done).autocorrectionDisabled()
        .disabled(voice.phase == .listening)
        .overlay(alignment: .topLeading) {
          if text.isEmpty {
            let shown = examples[example % examples.count]
            Text(shown).foregroundStyle(.muted).lineLimit(1).minimumScaleFactor(0.8)
              .id(shown).transition(.opacity)
              .allowsHitTesting(false).accessibilityHidden(true)
          }
        }
    }
    .font(tupaFont(17))
    .padding(.horizontal, 16).padding(.vertical, 12)
    .frame(maxWidth: .infinity, minHeight: 64, alignment: .leading)
    .background(.field, in: .rect(cornerRadius: 24, style: .continuous))
    .contentShape(.rect)
    .onTapGesture { typing = true }
    .onChange(of: text) {
      // A link from an assistant can be pasted here as well.
      if LinkContent.isLink(text) {
        let link = OpenedLink(text)
        Task {
          await closeSheets()
          router.form = nil
          router.opened = link
        }
        return
      }
      // Typing ends what was said, so late words don't replace it.
      if voice.phase != .listening, text != said { voice.cancel() }
      guard text.contains("\n") else { return }
      // The return key adds, because a sentence has one line.
      text = text.replacing("\n", with: " ").trimmingCharacters(in: .whitespaces)
      save(draft)
    }
  }

  private var microphone: some View {
    let listening = voice.phase == .listening
    return Button {
      if listening { return voice.stop() }
      typing = false
      before = text.trimmingCharacters(in: .whitespaces)
      Task { await voice.start() }
    } label: {
      TupaIconView(.mic).frame(width: 24, height: 24)
        .scaleEffect(listening && !reduceMotion ? 1.16 : 1)
        .animation(
          listening && !reduceMotion
            ? .easeInOut(duration: 0.7).repeatForever(autoreverses: true) : .default,
          value: listening
        )
        .foregroundStyle(listening ? .onInk : .ink)
        .frame(width: 64, height: 64)
        .background(listening ? .ink : .field, in: .circle)
        .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(t(listening ? "say.stop" : "say.listen"))
  }

  private var status: String? {
    switch voice.phase {
    case .idle: nil
    case .listening: t("say.listening")
    case .failed: t("say.unheard")
    case .refused: t("say.refused")
    }
  }

  private func day(of draft: Draft) -> Day? {
    switch draft {
    case .stop(let stop): stop.day ?? inView
    case .expense(let expense): expense.day
    case .idea: nil
    }
  }

  private func change(_ draft: Draft) {
    switch draft {
    case .expense(let expense): router.form = .expense(plan, draft: expense)
    case .stop(let stop), .idea(let stop):
      router.form = .stop(plan, day: day(of: draft), draft: stop)
    }
  }

  private func save(_ draft: Draft?) {
    guard let draft else {
      typing = true
      return
    }
    do {
      switch draft {
      case .expense(let expense):
        guard !expense.title.isEmpty else { return change(draft) }
        try store.saveExpense(
          ExpenseInput(
            title: expense.title, minor: expense.price.minor, currency: expense.price.currency,
            day: expense.day ?? context.today,
            payer: expense.payer ?? plan.me?.id ?? plan.people.first?.id ?? "",
            sharedBy: expense.sharedBy ?? plan.people.map(\.id)),
          in: plan.trip)
      case .stop(let stop), .idea(let stop):
        guard !stop.title.isEmpty else { return change(draft) }
        var details = StopDetails()
        (details.number, details.price) = (stop.number, stop.price)
        (details.people, details.status) = (stop.people, stop.status)
        let day = day(of: draft)
        try store.saveStop(
          StopInput(
            title: stop.title, kind: stop.kind, day: day, time: stop.time, endTime: stop.endTime,
            endDay: stop.kind == .stay ? day?.adding(stop.nights ?? 1) : nil, place: stop.place,
            details: details),
          in: plan.trip)
      }
      toasts.show(t("common.saved"))
      dismiss()
    } catch {
      toasts.show(t("common.saveFailed"))
    }
  }
}

/// What the line means, in the look of an entry. It opens the form for the details.
private struct Understood: View {
  let plan: TripPlan
  let draft: Draft
  let day: Day?
  let open: () -> Void

  var body: some View {
    Button(action: open) {
      HStack(spacing: 14) {
        TupaIconView(icon).frame(width: 24, height: 24)
          .contentTransition(.opacity).animation(.easeOut(duration: 0.2), value: icon)
        VStack(alignment: .leading, spacing: 2) {
          Text(title.isEmpty ? t("say.unnamed") : title).font(tupaFont(17, .semibold))
            .foregroundStyle(title.isEmpty ? .muted : .ink)
          Text(facts.joined(separator: " · "))
            .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
        }
        .multilineTextAlignment(.leading)
        Spacer(minLength: 0)
        TupaIconView(.edit).frame(width: 20, height: 20).foregroundStyle(.muted)
      }
      .padding(.horizontal, 16).padding(.vertical, 12)
      .frame(maxWidth: .infinity, minHeight: 64)
      .background(.field, in: .rect(cornerRadius: 24, style: .continuous))
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityHint(t("say.change"))
  }

  private var stop: StopDraft? {
    switch draft {
    case .stop(let stop), .idea(let stop): stop
    case .expense: nil
    }
  }
  private var expense: ExpenseDraft? {
    if case .expense(let expense) = draft { expense } else { nil }
  }
  private var title: String { stop?.title ?? expense?.title ?? "" }
  private var icon: TupaIcon { stop?.kind.icon ?? .receipt }
  private var facts: [String] {
    let me = plan.me ?? plan.people.first
    let names = plan.people
      .filter { $0.id != me?.id && (stop?.people ?? expense?.sharedBy ?? []).contains($0.id) }
      .map(\.name).joined(separator: formats.comma)
    let payer = plan.people.first { $0.id == expense?.payer }?.name
    return [
      day.map { formats.relativeDay($0, in: plan.timeZone) ?? formats.day($0) }
        ?? (stop == nil ? nil : t("say.idea")),
      stop?.time.map {
        [$0, stop?.endTime].compactMap(\.self).map(formats.clock).joined(separator: "–")
      },
      stop?.nights.map { t("say.nights", ["nights": $0]) },
      stop?.number,
      (stop?.price ?? expense?.price).map { formats.money($0.minor, $0.currency) },
      payer.map { t("say.paidBy", ["name": $0]) },
      names.isEmpty ? nil : t("say.with", ["names": names]),
    ].compactMap(\.self)
  }
}
