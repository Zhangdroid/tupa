import NoteCore
import SwiftUI
import TupaUI
import TupaTokens
import UIKit

/// One open note: the paper, what the bars around it show, and how its words are kept.
@MainActor @Observable final class Desk: PaperOwner {
  /// What the cursor is in, for the bars.
  struct Place: Equatable {
    var canUndo = false
    var isWriting = false
    var isCursor = true
    var kind = Line.Kind.text
    /// The kind as the menu calls it, and whether the line can be another one.
    var item = MenuItem.text
    var canTurn = false
    var link: WebLink?
    /// The chosen words lie in one line, so they can lead somewhere.
    var canLink = false
    /// The title has the keyboard.
    var isNaming = false
    var style: Style = []
    var canGoIn = false
    var canGoOut = false
    var canGoUp = false
    var canGoDown = false
    var query: MenuQuery?
    var cell: Cell?
  }
  struct Cell: Equatable {
    let line, row, column, rows, columns: Int
  }
  enum Panel: String, Identifiable {
    case things, send, versions
    var id: String { rawValue }
  }

  private(set) var id: String?
  private(set) var place = Place()
  /// The menu opened by the plus, without a slash in the words.
  var isMenuOpen = false
  /// The list of what the line can be.
  var isTurning = false
  /// The address of a link while someone writes it.
  var address: LinkDraft?
  struct LinkDraft: Equatable {
    var link: WebLink
    var text: String
  }
  var panel: Panel?
  var isPicking = false
  @ObservationIgnored let shelf: Shelf
  @ObservationIgnored let paper = Paper()
  @ObservationIgnored private var page = Page("")
  /// What the record says, as far as this screen knows.
  @ObservationIgnored private var kept = Draft()
  @ObservationIgnored private var isChanged = false
  @ObservationIgnored private var saving: Task<Void, Never>?
  @ObservationIgnored private var since: Date?
  @ObservationIgnored private var seen: [Ref: Thing] = [:]

  init(_ shelf: Shelf, _ id: String?) {
    (self.shelf, self.id) = (shelf, id)
    paper.owner = self
    paper.titleBox.onChange = { [weak self] _ in
      self?.paperChanged()
      // Now there is something to undo.
      self?.paperMoved()
    }
    if let note = shelf.note(id) { show(note.draft) }
    seen = things
    paper.footer = UIHostingConfiguration { Below(desk: self).environment(shelf).ignoresSafeArea() }
      .margins(.all, 0).makeContentView()
  }

  var note: Note? { shelf.note(id) }
  /// Another device removed it.
  var isGone: Bool { id != nil && note == nil }
  var draft: Draft { Draft(title: paper.titleBox.text, content: page.write(paper.whole)) }

  private func show(_ draft: Draft) {
    kept = draft
    page = Page(draft.content)
    paper.titleBox.show(draft.title)
    paper.load(page.lines)
  }
  private var things: [Ref: Thing] {
    let refs = paper.whole.flatMap { line in
      var refs = line.runs.compactMap(\.record)
      if case .card(let ref) = line.kind { refs.append(ref) }
      return refs
    }
    return refs.reduce(into: [:]) { $0[$1] = shelf.library.things[$1.id] }
  }

  /// The records changed, here or on another device.
  func follow() {
    if !isChanged, let note, note.draft != kept {
      show(note.draft)
      paper.forgetPast()
    }
    let now = things
    if now != seen {
      seen = now
      paper.redraw()
    }
    paper.setNeedsLayout()
  }

  // MARK: Keeping

  func paperChanged() {
    isChanged = true
    // What it offers to undo is no longer the last step.
    shelf.toasts.hide()
    isTurning = false
    let first = since ?? .now
    since = first
    saving?.cancel()
    // A pause in the writing, and at the latest after ten seconds.
    let wait = min(1.2, max(0, 10 - Date.now.timeIntervalSince(first)))
    saving = Task { [weak self] in
      try? await Task.sleep(for: .seconds(wait))
      if !Task.isCancelled { self?.save() }
    }
  }
  func save() {
    saving?.cancel()
    since = nil
    guard isChanged else { return }
    let now = draft
    isChanged = false
    if now == kept || id == nil && now.isBlank || isGone { return }
    shelf.attempt {
      let id = try shelf.store.saveNote(id, now)
      (self.id, kept) = (id, now)
      shelf.keep(id, now)
    }
  }
  func take(_ draft: Draft) {
    let lines = Page(draft.content).lines
    paper.change { $0 = Writing(lines) }
    paper.titleBox.show(draft.title)
    paperChanged()
    save()
  }

  // MARK: What the paper asks

  func paperMoved() {
    let writing = paper.writing
    var next = Place(canUndo: paper.canUndo, isWriting: paper.isFirstResponder)
    if let cell = paper.cell, case .table(let table) = paper.lines[cell.index].kind {
      next.isWriting = true
      next.cell = Cell(
        line: cell.index, row: cell.row, column: cell.column, rows: table.rows.count,
        columns: table.width)
      next.style = paper.grids[cell.index]?.active?.style ?? []
      next.isCursor = paper.grids[cell.index]?.active?.selectedRange.length ?? 0 == 0
    } else {
      next.isCursor = writing.isCursor
      next.kind = writing.line.kind
      next.item = writing.item
      next.canTurn = writing.canBecome
      next.link = writing.linkHere
      next.canLink = !writing.isCursor && writing.start.line == writing.end.line && writing.line.isProse
      next.style = paper.style
      next.canGoIn = writing.canIndent(by: 1)
      next.canGoOut = writing.canIndent(by: -1)
      next.canGoUp = writing.moved(by: -1) != nil
      next.canGoDown = writing.moved(by: 1) != nil
      next.query = paper.query
    }
    next.isNaming = !next.isWriting && paper.titleBox.isFirstResponder
    if next.query != nil || !next.isWriting { (isMenuOpen, isTurning) = (false, false) }
    // What is chosen now may be nothing that can become something else.
    if !next.canTurn { isTurning = false }
    if next != place { place = next }
  }
  func open(_ ref: Ref) {
    save()
    shelf.go(to: ref)
  }
  func card(_ ref: Ref, _ name: String, takeOut: @escaping () -> Void) -> UIView {
    let view = UIHostingConfiguration {
      CardView(ref: ref, name: name, desk: self, takeOut: takeOut)
        .environment(shelf).environment(shelf.store).environment(shelf.photos)
        .font(.tupa).foregroundStyle(.ink).tint(.ink)
        // Below a bar the card would step aside inside of its room.
        .ignoresSafeArea()
    }
    .margins(.all, 0).makeContentView()
    view.backgroundColor = .clear
    return view
  }
  func name(of ref: Ref) -> String? {
    shelf.library.things[ref.id].map(words.name)
  }
  func addPictures(_ images: [Data]) {
    Task {
      for image in images {
        do {
          let ref = try await shelf.addPhoto(image)
          shelf.read()
          put(ref)
        } catch { shelf.toasts.show(t("photo.unreadable")) }
      }
    }
  }

  // MARK: What the bars and the menu do

  func put(_ ref: Ref) {
    if paper.cell != nil { paper.goBelow(paper.cell!.index) }
    paper.change { $0.put(ref, name(of: ref) ?? "") }
    seen = things
  }
  /// What fits the words behind the slash.
  func menu(_ query: MenuQuery) -> (items: [MenuItem], things: [Thing]) {
    var items = MenuItem.found(query.words) { t($0.key) }
    if items.isEmpty {
      // Someone writes Chinese and has not chosen the signs yet. The keyboard parts them with narrow spaces.
      let typed = query.words.filter { !$0.isWhitespace && !"'’".contains($0) }
      if !typed.isEmpty, typed.allSatisfy(\.isASCII) {
        items = MenuItem.found(typed) { Self.spelled($0) }
      }
    }
    if query.sign == "@" { items = items.filter { [.note, .today, .tomorrow].contains($0) } }
    // All forms come first. Someone who types a name wants that record.
    if query.words.isEmpty, query.sign == "/" { return (items, []) }
    let all = shelf.library.things.values.filter { $0.id != id }
    let things = Array(findThings(all, query.words, wordsOf: words.searchWords).prefix(20))
    // Letters that are no word yet do not close the menu.
    if items.isEmpty, things.isEmpty, let settled = paper.settledQuery, settled != query {
      return menu(settled)
    }
    return (items, things)
  }
  /// The name of a form as a keyboard for Chinese spells it, such as `biaoge`.
  private static func spelled(_ item: MenuItem) -> String {
    if let known = spellings[item] { return known }
    let name = t(item.key)
    let letters = name.applyingTransform(.toLatin, reverse: false)?
      .applyingTransform(.stripDiacritics, reverse: false) ?? name
    // Also by the first letters, such as `bg`.
    let parts = letters.split(separator: " ")
    spellings[item] = parts.joined() + " " + parts.compactMap(\.first).map(String.init).joined()
    return spellings[item]!
  }
  private static var spellings: [MenuItem: String] = [:]
  func chooseFirst() -> Bool {
    guard let query = paper.query else { return false }
    let (items, things) = menu(query)
    if let item = items.first { choose(item) } else if let thing = things.first {
      choose(thing)
    } else if query.sign == "@", !query.words.allSatisfy(\.isWhitespace) {
      make(query.words.trimmingCharacters(in: .whitespaces))
    } else {
      return false
    }
    return true
  }
  func choose(_ item: MenuItem) {
    paper.settle()
    let back = paper.query?.length ?? 0
    isMenuOpen = false
    paper.closeMenu()
    func act(_ more: (inout Writing) -> Void) {
      paper.change {
        if back > 0 { $0.take(back: back) }
        more(&$0)
      }
    }
    switch item {
    case .text: act { if $0.line.kind != .text { $0.turn(into: $0.line.kind) } }
    case .heading1: act { $0.turn(into: .heading(1)) }
    case .heading2: act { $0.turn(into: .heading(2)) }
    case .heading3: act { $0.turn(into: .heading(3)) }
    case .list: act { $0.turn(into: .point) }
    case .numbers: act { $0.turn(into: .number(1)) }
    case .tasks: act { $0.turn(into: .task(false)) }
    case .fold: act { $0.wrap(.fold("FOLD")) }
    case .quote: act { $0.wrap(.quote) }
    case .callout: act { $0.wrap(.callout("NOTE")) }
    case .divider: act { $0.put(Line(.rule)) }
    case .code: act { $0.turn(into: .code(nil)) }
    case .table:
      var place = 0
      act { place = $0.put(Line(.table(Table(columns: 2, rows: 3)))) }
      paper.write(in: place, row: 0, column: 0)
    case .photo:
      act { _ in }
      isPicking = true
    case .thing:
      act { _ in }
      panel = .things
    case .note:
      act { _ in }
      shelf.attempt {
        let id = try shelf.store.saveNote(nil, Draft())
        shelf.read()
        put(Ref(type: noteType, zoneId: shelf.store.home!, id: id))
        save()
        if let note = shelf.note(id) { shelf.show(note) }
      }
    case .today, .tomorrow:
      let day = Date.now.addingTimeInterval(item == .today ? 0 : 86_400).day(in: .current)
      act { $0.replace(with: [Line(.text, [Run(words.day(day))])]) }
    }
  }
  func choose(_ thing: Thing) {
    paper.settle()
    let back = paper.query?.length ?? 0
    isMenuOpen = false
    paper.closeMenu()
    paper.change {
      if back > 0 { $0.take(back: back) }
      $0.put(thing.ref, words.name(thing))
    }
    seen = things
  }
  /// Names a note that is not there yet, and goes on writing here.
  func make(_ title: String) {
    paper.settle()
    let back = paper.query?.length ?? 0
    paper.closeMenu()
    shelf.attempt {
      let id = try shelf.store.saveNote(nil, Draft(title: title))
      shelf.read()
      paper.change {
        $0.take(back: back)
        $0.put(Ref(type: noteType, zoneId: shelf.store.home!, id: id), title)
      }
      seen = things
    }
  }
  /// What was said, at the cursor.
  func say(_ text: String) {
    paper.change { writing in
      let before = writing.line.runs.part(0..<writing.start.at).last?.text.last
      // Chinese and Japanese need no space between two sentences.
      let isTight = before.map { $0.isWhitespace || !$0.isASCII } ?? true
      writing.replace(with: [Line(.text, [Run((isTight ? "" : " ") + text)])])
    }
  }
  func toggle(_ style: Style) {
    if let cell = paper.cell { paper.grids[cell.index]?.active?.toggle(style) } else { paper.toggle(style) }
  }
  func changeTable(_ act: (inout Table, Cell) -> Void) {
    guard let cell = place.cell, case .table(var table) = paper.lines[cell.line].kind else { return }
    act(&table, cell)
    paper.take(table, at: cell.line, isTyping: false)
  }
  /// Asks where the chosen words lead, or the link with the cursor.
  func draftLink() {
    paper.settle()
    let now = paper.writing
    guard let link = now.linkHere
      ?? (now.start.line == now.end.line ? WebLink(start: now.start, end: now.end, address: "") : nil)
    else { return }
    // Whatever `address(from:)` does not add again stays in sight, or the link would lead elsewhere.
    let text = link.address.hasPrefix("https://") ? String(link.address.dropFirst(8)) : link.address
    address = LinkDraft(link: link, text: text)
  }
  /// The words only become a link with an address that leads somewhere.
  func keepLink() {
    guard let draft = address else { return }
    address = nil
    if let new = NoteCore.address(from: draft.text) { change(draft.link, to: new) }
    paper.becomeFirstResponder()
  }
  /// Enter closes the question too, also when nobody can go to that address. A button acts before this does.
  func leaveLink() {
    Task {
      guard address != nil else { return }
      address = nil
      paper.becomeFirstResponder()
    }
  }
  func change(_ link: WebLink, to address: String?) {
    paper.change(glides: false) { $0.link(address, from: link.start, to: link.end) }
  }
  func open(_ link: WebLink) {
    guard let address = NoteCore.address(from: link.address), let url = URL(string: address) else { return }
    save()
    UIApplication.shared.open(url)
  }
  func rest() {
    paper.window?.endEditing(true)
    // A cell hands the keyboard on to the paper that it lies on.
    if paper.isFirstResponder { paper.resignFirstResponder() }
  }
}

extension Desk: Hashable {
  nonisolated static func == (a: Desk, b: Desk) -> Bool { a === b }
  nonisolated func hash(into hasher: inout Hasher) { hasher.combine(ObjectIdentifier(self)) }
}
extension Font {
  static let tupa = tupaFont(17)
}
