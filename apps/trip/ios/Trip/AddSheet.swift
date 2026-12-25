import SwiftUI
import TripCore
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI

/// Everything that is added to a trip starts here. A line, written or said, fills in the form below
/// it. The same form can be filled in by hand, and what someone chose by hand stays.
struct AddSheet: View {
  let plan: TripPlan
  /// It stands on the first screen, where a new trip can be started too.
  let isHome: Bool
  /// It was opened for one kind.
  private let asksFor: AddKind?
  /// The free time it was opened for, and what could fill it.
  private let day: Day?
  private let time: String?
  private let ideas: [Idea]
  @State private var done = false
  @Environment(RecordStore.self) private var store
  @Environment(Router.self) private var router
  @Environment(Session.self) private var session
  @Environment(Toasts.self) private var toasts
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var text = ""
  /// Its facts are in the fields already, so it only is a name now.
  @State private var settled = ""
  /// The words from which the name was made.
  @State private var whole = ""
  /// What waited behind the words that are gone.
  @State private var waiting = ""
  /// Another sentence begins, and what the one before said will no longer count.
  @State private var anew = false
  @State private var reading = Reading()
  /// What a model read in the same words. It comes later and knows more ways to say things.
  @State private var better: (text: String, draft: Draft)?
  @State private var asked: (line: String, answer: Task<Void, Never>)?
  @State private var chosen: AddKind?
  @State private var known: AddKind?
  @State private var stopLayers: Layers<StopValues>
  @State private var expenseLayers: Layers<ExpenseValues>
  /// The form opens as soon as there is something to put in it.
  @State private var shown: Bool
  @State private var height: PresentationDetent
  /// What was there before someone spoke.
  @State private var before = ""
  @State private var voice: Dictation
  @State private var example = 0
  @FocusState private var typing: Bool

  private typealias Found = (
    parts: (first: String, rest: String), draft: Draft?, begins: SaidTrip?
  )
  /// Every field asks what the sentence says, and reading it takes a while. So it is read once.
  private final class Reading {
    private var text: String?
    private var found: Found?
    func of(_ text: String, _ read: () -> Found) -> Found {
      if text == self.text, let found { return found }
      let new = read()
      (self.text, found) = (text, new)
      return new
    }
    /// The same words mean something else now.
    func forget() { text = nil }
  }

  struct Left {
    let text: String
    let settled: String
    let whole: String
    var waiting = ""
    let chosen: AddKind?
    let known: AddKind?
    let stop: Layers<StopValues>
    let expense: Layers<ExpenseValues>
    let shown: Bool
  }

  init(
    plan: TripPlan, day: Day?, time: String? = nil, as kind: AddKind? = nil, isHome: Bool = false,
    left: Left? = nil
  ) {
    (self.plan, self.isHome, asksFor) = (plan, isHome, kind)
    (self.day, self.time) = (day, time)
    ideas = isHome || kind != nil ? [] : plan.ideas(for: day, at: time)
    _text = State(initialValue: left?.text ?? "")
    _settled = State(initialValue: left?.settled ?? "")
    _whole = State(initialValue: left?.whole ?? "")
    _waiting = State(initialValue: left?.waiting ?? "")
    _chosen = State(initialValue: left?.chosen ?? kind)
    _known = State(initialValue: left?.known)
    _stopLayers = State(
      initialValue: left?.stop ?? Layers(StopValues(plan, day: day, time: time)))
    _expenseLayers = State(initialValue: left?.expense ?? Layers(ExpenseValues(plan)))
    let opens = left?.shown ?? (time != nil || (kind != nil && kind != .task))
    _shown = State(initialValue: opens)
    _height = State(initialValue: opens ? .large : .medium)
    _voice = State(initialValue: Dictation(locale: formats.clocks))
  }

  // MARK: What the line says

  private var draft: Draft? {
    if text == settled { return nil }
    if let better, better.text == first { return better.draft }
    return read.draft
  }
  /// One line can hold a whole day. The form takes one plan after the other.
  private var read: Found {
    reading.of(text) {
      let context = context
      let parts = chosen == .task ? (first: text, rest: "") : firstOf(text, context)
      let begins = isHome && text.utf16.count <= 300 ? readTrip(text, context) : nil
      return (parts, readSentence(parts.first, context), begins)
    }
  }
  /// The trip that the words may begin.
  private var begins: SaidTrip? { chosen != nil || text == settled ? nil : read.begins }
  /// The words call it a trip, so that is what it becomes.
  private var journey: SaidTrip? { begins.flatMap { $0.isNamed ? $0 : nil } }
  /// Money that came back makes the expense smaller that it belongs to.
  private var isMoneyBack: Bool { kind == .expense && isRefund(name) }
  private var returned: Int? { parseAmount(expense.values.price, expense.values.currency) }
  private var lowered: [Expense] {
    plan.expenses.refundable(name, currency: expense.values.currency, minor: returned ?? 0)
  }
  private var first: String { text == settled ? text : read.parts.first }
  /// What comes after this plan.
  private var rest: String {
    text == settled || chosen == .task ? waiting : read.parts.rest
  }
  private var filled: Filled { Filled(draft, before: known) }
  private var kind: AddKind? { journey == nil ? chosen ?? filled.kind ?? known : nil }
  private var stop: Layers<StopValues> {
    var form = stopLayers
    form.read = filled.stop
    if case .stop(let kind) = kind { form[\.kind] = kind }
    return form
  }
  private var expense: Layers<ExpenseValues> {
    var form = expenseLayers
    form.read = filled.expense
    return form
  }
  /// Words whose meaning is in the fields go.
  private var name: String {
    let whole = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let draft else { return whole }
    switch (draft, kind) {
    case (.task(let title), _): return title
    case (_, .task?): return whole
    default: return name(of: draft)
    }
  }
  /// A flight without other words is called by its number.
  private func name(of draft: Draft) -> String {
    switch draft {
    case .stop(let stop), .idea(let stop): stop.title.isEmpty ? stop.number ?? "" : stop.title
    case .expense(let expense): expense.title
    case .task(let title): title
    }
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
      monthFirst: order?.first == "M", spends: chosen == .expense,
      // On another day of the trip a small hour belongs to that day.
      clock: day == nil || day == Date.now.day(in: plan.timeZone)
        ? Date.now.clock(in: plan.timeZone) : nil)
  }

  /// A model reads the words too, if there is one.
  private func consult(_ line: String) {
    guard session.understanding.reader != nil, asked?.line != line, isSentence(line) else { return }
    asked?.answer.cancel()
    let (context, known) = (context, known)
    asked = (
      line,
      Task {
        let read = readSentence(line, context)
        guard let draft = await session.understanding.draft(line, context, read: read),
          !Task.isCancelled
        else { return }
        accept(draft, for: line, before: known)
      }
    )
  }
  private func accept(_ draft: Draft, for line: String, before: AddKind?) {
    if text != settled, first == line {
      better = (line, draft)
      return
    }
    // The words are gone already. Another name or another sentence counts more than the answer.
    guard text == settled, whole == line, kind != .task else { return }
    let found = Filled(draft, before: before)
    stopLayers.learn(found.stop)
    expenseLayers.learn(found.expense)
    if let kind = found.kind { known = kind }
    let name = name(of: draft)
    if !name.isEmpty { write(name) }
  }

  private func settle() {
    // Without a name the words stay, so that nobody wonders where they went.
    guard draft != nil, kind != .task, !name.isEmpty, journey == nil else { return }
    let (first, rest) = (first, rest)
    consult(first)
    (whole, waiting) = (first, rest)
    let (name, kind) = (name, filled.kind)
    var (stop, expense) = (stop, expense)
    stop.settle()
    expense.settle()
    (stopLayers, expenseLayers) = (stop, expense)
    if let kind { known = kind }
    write(name)
  }
  /// What someone chooses by hand comes after what they wrote.
  private func choose(_ next: AddKind) {
    // "Coffee 4.50" has a price once it is an expense.
    if next == .expense, text.contains(where: \.isNumber) {
      (chosen, settled) = (next, "")
      reading.forget()
      return settle()
    }
    settle()
    if next == .task, text == settled, !whole.isEmpty { text = whole }
    chosen = next
  }
  /// New words are newer than the choices made by hand.
  private func listen(to filled: Filled) {
    if anew, filled.speaks {
      (anew, known) = (false, nil)
      stopLayers.forget()
      expenseLayers.forget()
    }
    stopLayers.read = filled.stop
    expenseLayers.read = filled.expense
    stopLayers.giveWay()
    expenseLayers.giveWay()
  }
  /// A name without anything to read in it.
  private func write(_ name: String) { (settled, text) = (name, name) }

  /// On the first screen a plan goes to the trip that is on. Its day may belong to another one.
  private var other: (trip: Trip, day: Day)? {
    var said = stopLayers
    said.read = filled.stop
    guard isHome, case .stop? = kind, said.isSaid(\.day), let day = said.values.day,
      !plan.trip.covers(day),
      let trip = store.trips.first(where: { !$0.readOnly && $0.covers(day) })
    else { return nil }
    return (trip, day)
  }
  private func add(to other: (trip: Trip, day: Day)) {
    guard let plan = store.plan(other.trip.id) else { return }
    let line = text == settled ? [whole, waiting].filter { !$0.isEmpty }.joined(separator: "; ") : text
    done = true
    goOn(with: line, in: plan, on: other.day)
  }
  /// The next thing gets a form of its own.
  private func goOn(with line: String, in plan: TripPlan, on day: Day?) {
    let next = Left(
      text: line, settled: "", whole: "", chosen: nil, known: nil,
      stop: Layers(StopValues(plan, day: day, time: nil)), expense: Layers(ExpenseValues(plan)),
      shown: true)
    let (request, router) = (FormRequest.add(plan, day: day, isHome: isHome), router)
    Task {
      await closeSheets()
      router.reopen(request, with: next)
    }
  }

  // MARK: The sheet

  private var listening: Bool { voice.phase == .asking || voice.phase == .listening }

  var body: some View {
    let kind = kind
    let filled = filled
    FormSheet(
      // The bar has one line. The question below says what this is for.
      isHome ? plan.title : t("add.title"),
      labels: FormLabels(
        cancel: t("common.cancel"), save: t(journey == nil ? "common.add" : "nav.trip"), delete: t("common.delete"),
        failed: t("common.saveFailed")),
      ready: journey != nil
        || (!name.isEmpty && !isMoneyBack && (kind != .expense || expense.values.isReady)),
      save: save
    ) {
      Section {
        line
      } footer: {
        if let status {
          HStack(spacing: 8) {
            if voice.phase == .listening {
              Image(systemName: "waveform")
                .symbolEffect(.variableColor.iterative, options: .repeating, isActive: !reduceMotion)
                .accessibilityHidden(true)
            }
            Text(status)
          }
          .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
          .padding(.top, 4).transition(.opacity)
        }
      }
      if let day, !ideas.isEmpty, text.isEmpty {
        Section {
          ForEach(ideas) { idea in
            Button {
              place(idea, on: day)
            } label: {
              HStack(spacing: 12) {
                TupaIconView(idea.kind.icon).frame(width: 26, height: 26)
                Text(idea.name).frame(maxWidth: .infinity, alignment: .leading)
                TupaIconView(.plus).frame(width: 18, height: 18).foregroundStyle(.muted)
              }
              .contentShape(.rect)
            }
            .buttonStyle(.plain)
          }
        } header: {
          FormCaption(t("add.fromIdeas"))
        }
      }
      if let other {
        Section {
          Button(t("add.otherTrip", ["title": other.trip.title])) { add(to: other) }
            .frame(maxWidth: .infinity)
        }
      }
      if let begins, !begins.isNamed {
        Section {
          Button("\(t("nav.trip"))\u{a0}· \(begins.place)") { begin(begins) }
            .frame(maxWidth: .infinity)
        }
      }
      Section {
        KindGrid(kinds: AddKind.all, columns: 4, chosen: kind, choose: choose)
      }
      .listRowInsets(.init()).listRowBackground(Color.clear)
      if shown, kind == .expense {
        ExpenseFields(
          plan: plan,
          form: Binding(
            get: { expense },
            set: {
              expenseLayers = $0
              settle()
            }), amountOnly: isMoneyBack)
        if isMoneyBack { refunds }
      } else if shown, kind != .task, journey == nil {
        StopFields(
          plan: plan, known: nil, form: Binding(
            get: { stop },
            set: {
              stopLayers = $0
              settle()
            }),
          title: Binding(get: { text }, set: write))
      }
      if isHome, !shown {
        Section {
          Button(t("nav.trip")) {
            Task {
              await closeSheets()
              router.form = .trip(nil)
            }
          }
          .frame(maxWidth: .infinity)
        }
        .listRowBackground(Color.clear)
        // Half a screen has just enough room for it.
        .listSectionSpacing(8)
      }
    }
    .animation(TupaTokens.Motion.morph, value: shown)
    .animation(TupaTokens.Motion.morph, value: kind)
    .animation(TupaTokens.Motion.morph, value: status)
    .contentMargins(.top, 12, for: .scrollContent)
    .presentationDetents([.medium, .large], selection: $height)
    // The second plan of a line opens with its words. They go to their fields like those just typed.
    .onAppear { if !text.isEmpty, text != settled, !typing { settle() } }
    .onDisappear {
      voice.cancel()
      asked?.answer.cancel()
    }
    .onChange(of: voice.text) {
      guard !voice.text.isEmpty else { return }
      let own = Filled(readSentence(voice.text, context), before: nil)
      // "With Mia" goes on. "Museum on Saturday" is something else.
      let other = known != nil && own.speaks && !own.title.isEmpty
      if other { anew = true }
      let words = other ? [voice.text] : [before, voice.text]
      text = words.filter { !$0.isEmpty }.joined(separator: " ")
      // The last words may come after the end.
      if !listening { settle() }
    }
    .onChange(of: listening) { if !listening { settle() } }
    .onChange(of: typing) { if !typing, !listening { settle() } }
    // A to-do keeps all its words. Once it becomes a plan, they go to their fields.
    .onChange(of: kind) { if !typing, !listening { settle() } }
    .onChange(of: kind != .task && (chosen != nil || filled.speaks)) { _, has in if has { open() } }
    // A to-do has no form, so nothing needs the whole screen.
    .onChange(of: kind == .task) { _, isTask in if isTask { height = .medium } }
    // Someone who pauses has written something worth a form.
    .task(id: text) {
      guard !shown, !text.isEmpty, !listening else { return }
      try? await Task.sleep(for: .seconds(0.7))
      if !Task.isCancelled { open() }
    }
    // Every letter would be too often.
    .task(id: text) {
      guard text != settled, !listening, kind != .task else { return }
      try? await Task.sleep(for: .seconds(0.7))
      if !Task.isCancelled, text != settled { consult(first) }
    }
    .modifier(SaysUnsaved(left: left))
    .sensoryFeedback(.selection, trigger: listening)
    .task(id: text.isEmpty) {
      while text.isEmpty, !Task.isCancelled {
        try? await Task.sleep(for: .seconds(3))
        if !Task.isCancelled { withAnimation(.easeInOut(duration: 0.35)) { example += 1 } }
      }
    }
  }

  /// The expenses that the money may have come back from.
  private var refunds: some View {
    let lowered = lowered
    return Section {
      ForEach(lowered) { one in
        Button {
          lower(one)
        } label: {
          HStack(spacing: 12) {
            Text(one.purchase.title ?? t("nav.expense"))
              .frame(maxWidth: .infinity, alignment: .leading)
            Text(formats.money(one.purchase.totalMinor, one.purchase.currency)).monospacedDigit()
          }
          .contentShape(.rect)
        }
        .buttonStyle(.plain)
      }
    } header: {
      FormCaption(t(lowered.isEmpty ? "add.refundNone" : "add.refund"))
    }
  }
  private func lower(_ one: Expense) {
    guard let returned else { return }
    if returned < one.purchase.totalMinor {
      done = true
      let (request, router) = (FormRequest.expense(plan, one, refund: returned), router)
      Task {
        await closeSheets()
        router.form = request
      }
      return
    }
    do {
      let undo = try store.remove(one.id, from: plan.trip)
      done = true
      tell(t("common.deleted"), undo)
      router.form = nil
    } catch {
      toasts.show(t("common.saveFailed"))
    }
  }
  /// The words begin a trip of their own, which has its own form.
  private func begin(_ said: SaidTrip) {
    done = true
    let router = router
    Task {
      await closeSheets()
      router.form = .trip(nil, said: said)
    }
  }

  private func open() {
    guard kind != .task else { return }
    (shown, height) = (true, .large)
  }

  private var prompt: String {
    if voice.phase == .listening { return t("add.speak") }
    switch chosen {
    case .expense: return t("form.expenseExample")
    case .task: return t("add.taskExample")
    case .stop(let kind): return t("example.\(kind.rawValue)")
    case nil:
      let examples = t("say.examples").split(separator: "|").map(String.init)
      return examples[example % examples.count]
    }
  }

  private var line: some View {
    let label = t(kind == .expense ? "form.expenseTitle" : "say.label")
    return HStack(spacing: 12) {
      VStack(alignment: .leading, spacing: 2) {
        Text(label).font(tupaFont(13, relativeTo: .caption)).foregroundStyle(.muted)
          .accessibilityHidden(true)
        TextField("", text: $text, axis: .vertical)
          .accessibilityLabel(label)
          .accessibilityHint(prompt)
          .font(tupaFont(18))
          // Without a fixed size it stays as tall as the sentence was, when only its name is left.
          .fixedSize(horizontal: false, vertical: true)
          .lineLimit(1...4).focused($typing).submitLabel(.done).autocorrectionDisabled()
          .disabled(listening)
          .overlay(alignment: .topLeading) {
            Text(prompt).font(tupaFont(18)).foregroundStyle(.muted)
              .lineLimit(1).minimumScaleFactor(0.8)
              .id(prompt).transition(.opacity)
              // It makes room for the first letter at once, so the two never lie on each other.
              .opacity(text.isEmpty ? 1 : 0)
              .transaction(value: text.isEmpty) { $0.animation = nil }
              .allowsHitTesting(false).accessibilityHidden(true)
          }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .contentShape(.rect)
      .onTapGesture { typing = true }
      if voice.able { microphone }
    }
    .padding(.vertical, 4)
    .onChange(of: text) { old, _ in
      if typing, replaces(text, settled) { anew = true }
      if text != settled, text != old { listen(to: filled) }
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
      if typing, voice.phase != .idle || !voice.text.isEmpty { voice.cancel() }
      guard text.contains("\n") else { return }
      // The return key ends the line, because a sentence has only one.
      // Lines that were pasted are things of their own.
      let gap = text.count > old.count + 1 ? "; " : " "
      text = text.trimmingCharacters(in: .whitespacesAndNewlines).replacing("\n", with: gap)
      typing = false
    }
  }

  private var microphone: some View {
    Button {
      if listening { return voice.stop() }
      typing = false
      settle()
      before = text.trimmingCharacters(in: .whitespaces)
      Task { await voice.start() }
    } label: {
      ZStack {
        TupaIconView(.mic).frame(width: 24, height: 24)
          .scaleEffect(listening ? 0.3 : 1).opacity(listening ? 0 : 1)
        RoundedRectangle(cornerRadius: 4).frame(width: 14, height: 14)
          .scaleEffect(listening ? 1 : 0.3).opacity(listening ? 1 : 0)
      }
      .foregroundStyle(listening ? .onInk : .ink)
      .frame(width: 48, height: 48)
      .background(listening ? AnyShapeStyle(.ink) : AnyShapeStyle(.formField), in: .circle)
      .contentShape(.rect)
      .animation(reduceMotion ? nil : TupaTokens.Motion.lift, value: listening)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(t(listening ? "say.stop" : "say.listen"))
  }

  private var status: String? {
    switch voice.phase {
    case .idle:
      if let journey {
        "\(journey.place)\u{a0}· \(formats.range(journey.startDay, journey.endDay))"
      } else {
        rest.isEmpty ? nil : t("add.next", ["line": rest])
      }
    case .asking: t("say.asking")
    case .listening: t("say.listening")
    case .failed: t("say.unheard")
    case .refused: t("say.refused")
    }
  }

  /// What closing now would lose.
  private var left: Left? {
    let nothing =
      text.isEmpty && chosen == asksFor && !stopLayers.isChanged && !expenseLayers.isChanged
    // A link that was pasted opens by itself.
    if done || nothing || LinkContent.isLink(text) { return nil }
    return Left(
      text: text, settled: settled, whole: whole, waiting: waiting, chosen: chosen, known: known, stop: stopLayers,
      expense: expenseLayers, shown: shown)
  }

  /// One tap puts an idea into the free time.
  private func place(_ idea: Idea, on day: Day) {
    do {
      let undo = try store.schedule(idea, on: day, at: time, in: plan.trip)
      done = true
      tell(t("ideas.scheduled", ["title": idea.name, "day": formats.day(day)]), undo)
      router.form = nil
    } catch {
      toasts.show(t("common.saveFailed"))
    }
  }

  private func save() throws -> String? {
    if let journey {
      begin(journey)
      return nil
    }
    if isMoneyBack, !name.isEmpty { return t(lowered.isEmpty ? "add.refundNone" : "add.refund") }
    let (rest, day) = (rest, stop.values.day ?? day)
    let problem = try submit()
    done = problem == nil
    if done, !rest.isEmpty {
      // It goes on where this one was, until a plan names another day.
      goOn(with: rest, in: plan, on: day)
    }
    return problem
  }
  private func submit() throws -> String? {
    let name = name
    if name.isEmpty {
      let empty = kind == .expense ? "error.expense" : "add.missing"
      return t(text.isEmpty ? empty : "add.nameless")
    }
    switch kind {
    case .task:
      let undo = try store.addTask(name, to: plan.trip)
      tell(t("add.toList"), undo)
    case .expense:
      switch expense.values.input(title: name) {
      case .failure(let problem): return problem.text
      case .success(let input):
        let undo = try store.saveExpense(input, in: plan.trip)
        tell(t("add.toMoney"), undo)
      }
    default:
      switch stop.values.input(title: name, in: plan) {
      case .failure(let problem): return problem.text
      case .success(let input):
        let added = try store.addStop(input, to: plan.trip)
        router.show(added.plan, of: plan)
        let told = input.day.map { t("add.toDay", ["day": formats.day($0)]) } ?? t("add.toIdeas")
        tell(isOutside(input.day) ? "\(told)\u{a0}· \(t("trip.outside"))" : told, added.undo)
      }
    }
    return nil
  }
  private func isOutside(_ day: Day?) -> Bool {
    guard let day, plan.trip.details.startDay != nil else { return false }
    return !plan.trip.covers(day)
  }
  /// From the first screen it is not in sight which trip it went to.
  private func tell(_ words: String, _ undo: @escaping @MainActor () throws -> Void) {
    toasts.show(isHome ? "\(plan.title)\u{a0}· \(words)" : words, undoLabel: t("common.undo")) { try? undo() }
  }
}

/// One word is a name. There is nothing in it for a model to find.
private func isSentence(_ line: String) -> Bool {
  line.contains(/\S\s+\S|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]{4}/)
}
