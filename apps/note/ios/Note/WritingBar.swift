import NoteCore
import SwiftUI
import TupaAppUI
import TupaTokens
import TupaUI

/// What lies above the keyboard: the menu once someone typed a slash, what fits the place of the cursor, and
/// the few things that everyone needs all the time.
struct WritingBar: View {
  let desk: Desk
  /// What the page has for the bars and the words together.
  let height: CGFloat
  @State private var voice = Dictation(locale: Locale(identifier: t.language))
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    let place = desk.place
    let query = place.query ?? (desk.isMenuOpen ? MenuQuery(sign: "/", words: "") : nil)
    VStack(spacing: 8) {
      // The container draws its glass above everything in it, and would blur the list on the glass.
      let most = min(268, max(120, height - 140))
      if let query {
        MenuPanel(desk: desk, query: query, most: most)
      } else if desk.isTurning {
        KindPanel(desk: desk, now: place.item, most: most)
      }
      GlassEffectContainer(spacing: 8) {
        VStack(spacing: 8) {
          if query != nil || desk.isTurning {
            EmptyView()
          } else if let heard {
            heard.frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 20)
              .padding(.vertical, 14)
              .onGlass(in: .rect(cornerRadius: 24, style: .continuous))
          } else if hasMore(place) {
            more(place)
          }
          main(place)
        }
        // The keys have one size, like those of the system.
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
      }
    }
    .padding(.horizontal, 12).padding(.bottom, 8)
    .background {
      // The words fade out before the bars, so none shows between two of them.
      LinearGradient(
        stops: [
          .init(color: .page.opacity(0), location: 0), .init(color: .page, location: 0.3),
        ], startPoint: .top, endPoint: .bottom
      )
      .padding(.top, -18).ignoresSafeArea().allowsHitTesting(false)
    }
    .animation(reduceMotion ? nil : TupaTokens.Motion.lift, value: place.query == nil && !desk.isMenuOpen && !desk.isTurning)
    .onChange(of: voice.phase) {
      guard voice.phase == .idle, !voice.text.isEmpty else { return }
      desk.say(voice.text)
      voice.cancel()
    }
    .onDisappear { voice.cancel() }
  }

  // MARK: Always there

  private func main(_ place: Desk.Place) -> some View {
    HStack(spacing: 0) {
      Button {
        desk.isTurning = false
        desk.isMenuOpen.toggle()
        desk.paper.closeMenu()
      } label: {
        TupaIconView(.plus).frame(width: 26, height: 26)
          .rotationEffect(.degrees(desk.isMenuOpen ? 45 : 0)).key()
      }
      .accessibilityLabel(t("nav.put"))
      .disabled(place.cell != nil).opacity(place.cell == nil ? 1 : 0.35)
      Button {
        desk.isMenuOpen = false
        desk.paper.closeMenu()
        desk.isTurning.toggle()
      } label: {
        // A list and a box have a key of their own beside it, and one sign twice would only confuse.
        Sign(item: [.list, .tasks].contains(place.item) ? .text : place.item, size: 19).key(desk.isTurning)
      }
      .accessibilityLabel(t("block.turn") + ": " + t(place.item.key))
      .disabled(!place.canTurn).opacity(place.canTurn ? 1 : 0.35)
      letter("B", t("tools.bold"), isOn: place.style.contains(.bold)) { desk.toggle(.bold) }
      sign(.list, t("tools.list"), isOn: place.kind == .point) {
        desk.paper.change { $0.turn(into: .point) }
      }
      .disabled(place.cell != nil).opacity(place.cell == nil ? 1 : 0.35)
      sign(.tasks, t("tools.boxes"), isOn: isTask(place.kind)) {
        desk.paper.change { $0.turn(into: .task(false)) }
      }
      .disabled(place.cell != nil).opacity(place.cell == nil ? 1 : 0.35)
      if voice.able { microphone }
    }
    .buttonStyle(PressButton())
    .padding(.horizontal, 6)
    .onGlass(.regular.interactive(), in: .capsule)
    .accessibilityElement(children: .contain).accessibilityLabel(t("tools.label"))
  }
  private func letter(_ sign: String, _ label: String, isOn: Bool, act: @escaping () -> Void)
    -> some View
  {
    Button(action: act) { Text(sign).font(tupaFont(20, .bold)).key(isOn) }
      .accessibilityLabel(label).accessibilityAddTraits(isOn ? .isSelected : [])
  }
  private func sign(_ icon: TupaIcon, _ label: String, isOn: Bool = false, act: @escaping () -> Void)
    -> some View
  {
    Button(action: act) { TupaIconView(icon).frame(width: 24, height: 24).key(isOn) }
      .accessibilityLabel(label).accessibilityAddTraits(isOn ? .isSelected : [])
  }
  private func isTask(_ kind: Line.Kind) -> Bool { if case .task = kind { true } else { false } }

  // MARK: Speaking

  private var isListening: Bool { voice.phase == .asking || voice.phase == .listening }
  private var microphone: some View {
    Button {
      if isListening { voice.stop() } else { Task { await voice.start() } }
    } label: {
      ZStack {
        TupaIconView(.mic).frame(width: 24, height: 24).opacity(isListening ? 0 : 1)
        RoundedRectangle(cornerRadius: 4).frame(width: 14, height: 14).opacity(isListening ? 1 : 0)
      }
      .key(isListening)
    }
    .accessibilityLabel(t(isListening ? "voice.stop" : "voice.listen"))
  }
  private var heard: Text? {
    switch voice.phase {
    case .idle: nil
    case .asking: Text(t("voice.phone.asking")).foregroundStyle(.muted)
    case .listening:
      voice.text.isEmpty ? Text(t("voice.speak")).foregroundStyle(.muted) : Text(voice.text)
    case .failed: Text(t("voice.state.unheard")).foregroundStyle(.muted)
    case .refused: Text(t("voice.phone.refused")).foregroundStyle(.muted)
    }
  }

  // MARK: What fits the place

  private func isItem(_ kind: Line.Kind) -> Bool { Line(kind).isItem }
  private func hasMore(_ place: Desk.Place) -> Bool {
    place.cell != nil || !place.isCursor || isItem(place.kind) || place.link != nil
  }
  @ViewBuilder private func more(_ place: Desk.Place) -> some View {
    ScrollView(.horizontal) {
      HStack(spacing: 0) {
        if let cell = place.cell {
          group(t("tools.row.name")) {
            sign(.minus, t("tools.row.less")) { desk.changeTable { $0.removeRow($1.row) } }
              .disabled(cell.rows < 2)
            sign(.plus, t("tools.row.more")) { desk.changeTable { $0.addRow(below: $1.row) } }
          }
          group(t("tools.column.name")) {
            sign(.minus, t("tools.column.less")) { desk.changeTable { $0.removeColumn($1.column) } }
              .disabled(cell.columns < 2)
            sign(.plus, t("tools.column.more")) { desk.changeTable { $0.addColumn(after: $1.column) } }
          }
        }
        if place.isCursor, let link = place.link {
          Button { desk.open(link) } label: {
            Text(short(link.address)).font(tupaFont(16, .semibold)).underline().lineLimit(1)
              .frame(maxWidth: 190, alignment: .leading).fixedSize(horizontal: true, vertical: false)
              .padding(.horizontal, 14).frame(minHeight: 52).contentShape(.rect)
          }
          .accessibilityAddTraits(.isLink)
          sign(.edit, t("link.change")) { desk.draftLink() }
          sign(.close, t("link.remove")) { desk.change(link, to: nil) }
        }
        if !place.isCursor {
          Button { desk.toggle(.italic) } label: {
            Text("I").font(tupaFont(20, .semibold)).transformEffect(.init(a: 1, b: 0, c: -0.2, d: 1, tx: 3, ty: 0))
              .key(place.style.contains(.italic))
          }
          .accessibilityLabel(t("tools.italic"))
          Button { desk.toggle(.strike) } label: {
            Text("S").font(tupaFont(20, .semibold)).strikethrough().key(place.style.contains(.strike))
          }
          .accessibilityLabel(t("tools.strike"))
          Button { desk.toggle(.code) } label: {
            Text(verbatim: "</>").font(.system(size: 15, weight: .semibold, design: .monospaced))
              .key(place.style.contains(.code))
          }
          .accessibilityLabel(t("tools.code"))
          if place.canLink {
            Button { desk.draftLink() } label: {
              Text(t("link.name")).font(tupaFont(16, .semibold)).fixedSize()
                .padding(.horizontal, 14).foregroundStyle(place.link == nil ? .ink : .onInk)
                .frame(minHeight: 38).background(.ink.opacity(place.link == nil ? 0 : 1), in: .capsule)
                .frame(minHeight: 52).contentShape(.rect)
            }
            .accessibilityAddTraits(place.link == nil ? [] : .isSelected)
          }
        } else if isItem(place.kind), place.cell == nil {
          sign(.left, t("phone.out")) { desk.paper.change { $0.indent(by: -1) } }
            .disabled(!place.canGoOut)
          sign(.right, t("phone.in")) { desk.paper.change { $0.indent(by: 1) } }
            .disabled(!place.canGoIn)
          sign(.arrowUp, t("tools.move.up")) { move(-1) }.disabled(!place.canGoUp)
          Button { move(1) } label: {
            TupaIconView(.arrowUp).frame(width: 24, height: 24).rotationEffect(.degrees(180)).key()
          }
          .accessibilityLabel(t("tools.move.down")).disabled(!place.canGoDown)
          letter("1.", t("tools.numbers"), isOn: isNumber(place.kind)) {
            desk.paper.change { $0.turn(into: .number(1)) }
          }
        }
      }
      .padding(.horizontal, 6)
    }
    .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize, axes: .horizontal)
    .buttonStyle(Dimmed())
    .fixedSize(horizontal: false, vertical: true)
    .onGlass(in: .capsule)
  }
  private func isNumber(_ kind: Line.Kind) -> Bool { if case .number = kind { true } else { false } }
  private func move(_ step: Int) {
    desk.paper.change { writing in if let next = writing.moved(by: step) { writing = next } }
  }
  private func group(_ name: String, @ViewBuilder keys: () -> some View) -> some View {
    HStack(spacing: 0) {
      Text(name).font(tupaFont(15, .semibold)).foregroundStyle(.muted).padding(.leading, 12)
        .fixedSize()
      keys()
    }
  }
}

private struct Dimmed: ButtonStyle {
  @Environment(\.isEnabled) private var isEnabled
  func makeBody(configuration: Configuration) -> some View {
    configuration.label.opacity(!isEnabled ? 0.3 : configuration.isPressed ? 0.55 : 1)
  }
}
extension View {
  /// What Enter takes.
  fileprivate func first(_ isFirst: Bool) -> some View {
    background(.recess.opacity(isFirst ? 1 : 0), in: .rect(cornerRadius: 16, style: .continuous))
  }
  /// One key of the bar.
  fileprivate func key(_ isOn: Bool = false) -> some View {
    foregroundStyle(isOn ? .onInk : .ink)
      .frame(width: 42, height: 38)
      .background(.ink.opacity(isOn ? 1 : 0), in: .capsule)
      .frame(minWidth: 48, maxWidth: .infinity, minHeight: 52).contentShape(.rect)
  }
}

/// Every form that a line can take and everything that a note can hold, narrowed down while someone types.
private struct MenuPanel: View {
  let desk: Desk
  let query: MenuQuery
  /// On a small phone it leaves room for the line that someone writes in.
  let most: CGFloat

  var body: some View {
    let (items, things) = desk.menu(query)
    let name = query.sign == "@" ? query.words.trimmingCharacters(in: .whitespaces) : ""
    if items.isEmpty, things.isEmpty, name.isEmpty {
      // Someone who only writes a slash is not disturbed.
      EmptyView()
    } else {
      ScrollView {
        VStack(alignment: .leading, spacing: 0) {
          ForEach(items, id: \.self) { item in
            if item.isFirst, item != items.first { line }
            Button { desk.choose(item) } label: { MenuRow(item: item).first(item == items.first && !query.words.isEmpty) }
          }
          if !items.isEmpty, !things.isEmpty { line }
          if query.sign == "@", !things.isEmpty {
            Text(t("slash.everything")).font(tupaFont(15, .semibold)).foregroundStyle(.muted)
              .padding(.horizontal, 10).padding(.top, 6).padding(.bottom, 4)
              .accessibilityAddTraits(.isHeader)
          }
          ForEach(things) { thing in
            Button { desk.choose(thing) } label: {
              ThingRow(thing: thing, side: 36).first(items.isEmpty && thing == things.first)
            }
          }
          if !name.isEmpty {
            Button { desk.make(name) } label: {
              MenuRow(item: .note, name: t("slash.make", ["q": name])).first(items.isEmpty && things.isEmpty)
            }
          }
        }
        .padding(8)
      }
      .id(query.words)
      .panel(most)
    }
  }
  private var line: some View {
    Rectangle().fill(.line).frame(height: 1).padding(.horizontal, 12).padding(.vertical, 6)
  }
}

/// Everything that the line can be, with the present kind marked.
private struct KindPanel: View {
  let desk: Desk
  let now: MenuItem
  let most: CGFloat
  var body: some View {
    ScrollViewReader { list in
      ScrollView {
        VStack(spacing: 0) {
          ForEach(Writing.kinds, id: \.self) { item in
            Button {
              desk.isTurning = false
              desk.paper.become(item)
            } label: {
              MenuRow(item: item).first(item == now)
            }
            .accessibilityAddTraits(item == now ? .isSelected : [])
            .id(item)
          }
        }
        .padding(8)
        // Around the list itself, or VoiceOver sees one thing without its rows.
        .accessibilityElement(children: .contain).accessibilityLabel(t("block.turn"))
      }
      .panel(most)
      .onAppear { list.scrollTo(now, anchor: .center) }
    }
  }
}
extension View {
  /// The glass on which a list lies above the keys.
  fileprivate func panel(_ most: CGFloat) -> some View {
    buttonStyle(RowButton())
      .frame(maxHeight: most).fixedSize(horizontal: false, vertical: true)
      .clipShape(.rect(cornerRadius: 28, style: .continuous))
      .background { Color.clear.onGlass(in: .rect(cornerRadius: 28, style: .continuous)) }
      .environment(\.onGlass, true)
  }
}

private struct MenuRow: View {
  let item: MenuItem
  var name: String?
  var body: some View {
    HStack(spacing: 14) {
      Sign(item: item).dynamicTypeSize(...DynamicTypeSize.xLarge).frame(width: 36, height: 36)
        .background(.recess, in: .rect(cornerRadius: 11, style: .continuous))
        .accessibilityHidden(true)
      Text(name ?? t(item.key)).font(tupaFont(17, .semibold)).lineLimit(2).multilineTextAlignment(.leading)
      Spacer(minLength: 0)
    }
    .padding(.horizontal, 8).frame(minHeight: 48).contentShape(.rect)
  }
}

/// What stands for a kind of line.
private struct Sign: View {
  let item: MenuItem
  var size: CGFloat = 16
  var body: some View {
    switch item {
    case .text: letters("Aa")
    case .heading1: letters("H1")
    case .heading2: letters("H2")
    case .heading3: letters("H3")
    case .list: icon(.list)
    case .numbers: letters("1.")
    case .tasks: icon(.tasks)
    case .fold: icon(.right)
    case .quote: letters("”")
    case .callout: icon(.idea)
    case .divider: icon(.minus)
    case .code: Text(verbatim: "</>").font(.system(size: size * 0.8, weight: .semibold, design: .monospaced))
    case .table: icon(.table)
    case .photo: icon(.photo)
    case .thing: icon(.suitcase)
    case .note: icon(.notebook)
    case .today, .tomorrow: icon(.calendar)
    }
  }
  private func icon(_ icon: TupaIcon) -> some View { TupaIconView(icon).frame(width: 22, height: 22) }
  private func letters(_ words: String) -> some View {
    Text(verbatim: words).font(tupaFont(size, .bold))
  }
}
