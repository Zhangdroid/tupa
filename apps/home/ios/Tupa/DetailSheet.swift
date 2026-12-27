import HomeCore
import QuickLook
import SwiftUI
import TupaAccount
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI
import UniformTypeIdentifiers

/// One thing: what it says, who can open it, how it is kept, and exactly what the server has.
struct DetailSheet: View {
  let item: Item
  /// Leads into a trip, by the ID of its zone.
  var onInside: (String) -> Void = { _ in }
  private enum Page { case details, original }
  @State private var page = Page.details
  @State private var busy = false
  /// The record with the name that it got on this page. What happens next must carry that name too.
  @State private var renamed: Record?
  /// The last new name on its way, and the record as the server has it then.
  @State private var renaming: Task<Record, Never>?
  @Environment(Library.self) private var library
  @Environment(Toasts.self) private var toasts
  @Environment(\.words) private var words
  @Environment(\.dismiss) private var dismiss
  private var record: Record { renamed ?? item.record }

  var body: some View {
    // What the server says now, so someone who lost their access is gone from here too.
    let zone = library.overview?.zone(of: record)
    let isWhole = zone?.header?.id == record.id
    Group {
      // Whether it is in the bin does not change while the sheet is open.
      if record.deleted {
        content(zone, isWhole: isWhole).scrolls(above: restoring)
      } else {
        content(zone, isWhole: isWhole)
      }
    }
    .scrolls(below: SheetTitle(words.title(record), close: t("common.close")))
    // The one of the page lies behind this sheet.
    .overlay(alignment: .bottom) { ToastView().padding(.bottom, record.deleted ? 140 : 16) }
    .font(tupaFont(17)).foregroundStyle(.ink).tint(.ink)
    .glassSheet()
  }

  private func content(_ zone: Inventory.Zone?, isWhole: Bool) -> some View {
    ScrollView {
      VStack(spacing: 14) {
        Segments(
          t("item.view"), selection: $page,
          items: [(.details, t("item.details")), (.original, t("item.original"))])
        if page == .details {
          CardStack {
            if item.assetId != nil { FileCard(item: item) }
            if let type = record.fileType, !record.deleted, zone?.personal == true {
              NameCard(name: words.title(record)) { rename(to: $0) }
              KindCard(type: type) { refile(as: $0) }
            }
            // A trip is known by what is in it and who can open it, not by its fields.
            if !isWhole { FactsCard(record: record) }
            if isWhole, !record.deleted, let zone, !zone.contents.isEmpty { inside(zone) }
            if !record.deleted, let zone { ReadersCard(record: record, zone: zone) }
            if isWhole { FactsCard(record: record) }
            StateCard(item: item)
            // What is inside a trip is deleted in its app, which knows what else hangs on it.
            if !record.deleted, isWhole || zone?.personal == true { deleting(isWhole: isWhole) }
            if record.deleted {
              // Who can open it once it is back, said before and not after.
              if let zone, let doors = library.overview?.doors {
                let names = words.readers(readersOnce(record, in: zone, doors: doors))
                if !names.isEmpty {
                  Text(t("bin.opensAgain", ["names": words.list(names)]))
                    .foregroundStyle(.muted).card()
                }
              }
              Text(t(zone?.personal == false ? "bin.eraseWhole" : "bin.erase"))
                .foregroundStyle(.muted).card()
            }
          }
          .transition(.opacity)
        } else {
          Original(record: record).transition(.opacity)
        }
      }
      .animation(.easeOut(duration: 0.2), value: page)
      .padding(.horizontal, 14).padding(.top, 12).padding(.bottom, TupaTokens.Space.lg)
    }
  }

  private func inside(_ zone: Inventory.Zone) -> some View {
    VStack(alignment: .leading, spacing: 12) {
      CardTitle(t("item.inside"))
      ForEach(kinds(in: zone.contents)) { kind in
        HStack(spacing: 14) {
          TupaIconView(TupaIcon(rawValue: kind.icon) ?? .chip).frame(width: 26, height: 26)
          Text(words.kind(kind))
          Spacer()
          Text(words.count(kind.count)).foregroundStyle(.muted).monospacedDigit()
        }
      }
      Button(t("item.showInside")) {
        dismiss()
        onInside(zone.id)
      }
      .buttonStyle(SoftButton()).padding(.top, 4)
    }
    .card()
  }

  private func deleting(isWhole: Bool) -> some View {
    let names = library.overview.map { words.readers($0.readers(of: record)) } ?? []
    let parts = [
      isWhole ? t("bin.whole") : nil,
      t("bin.apps"),
      names.isEmpty ? nil : t("bin.readers", ["names": words.list(names)]), t("bin.back"),
    ].compactMap(\.self)
    return VStack(alignment: .leading, spacing: 14) {
      Text(parts.joined(separator: words.gap))
        .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
      Button {
        delete(isWhole: isWhole)
      } label: {
        HStack(spacing: 10) {
          TupaIconView(.trash).frame(width: 22, height: 22)
          Text(t("bin.move"))
        }
      }
      .buttonStyle(SoftButton())
    }
    .card()
  }

  /// The page below shows at once that it is gone, and offers the way back.
  private func delete(isWhole: Bool) {
    let (library, toasts, shown, renaming) = (library, toasts, record, renaming)
    let name = words.title(shown)
    dismiss()
    Task {
      let record = await renaming?.value ?? shown
      do {
        try await library.server.delete(record, isWhole: isWhole)
        toasts.show(t("bin.moved", ["name": name]), undoLabel: t("common.undo")) {
          Task {
            do { try await library.server.restore(record) } catch {
              toasts.show(t("bin.notRestored"))
            }
            library.changed()
          }
        }
      } catch { toasts.show(t("bin.notMoved")) }
      library.changed()
    }
  }

  private func rename(to title: String) {
    let (library, toasts, record) = (library, toasts, record)
    let old = words.title(record)
    named(title)
    renaming = Task {
      var now = record
      do {
        try await library.server.rename(record, to: title)
        now = await reread(record, title)
        toasts.show(
          t("item.renamed", ["old": old, "name": title]), undoLabel: t("common.undo")
        ) {
          renaming = Task {
            var back = now
            do {
              try await library.server.rename(record, to: old)
              named(old)
              back = await reread(now, old)
            } catch { toasts.show(t("item.notRenamed")) }
            library.changed()
            return back
          }
        }
      } catch {
        named(old)
        toasts.show(t("item.notRenamed"))
      }
      library.changed()
      return now
    }
  }
  private func named(_ title: String) {
    var next = record
    next.payload["title"] = .string(title)
    renamed = next
  }
  /// The server refuses to delete a record that changed since it was read, and a new name is a change.
  private func reread(_ record: Record, _ title: String) async -> Record {
    var next = record
    next.payload["title"] = .string(title)
    return (try? await library.server.record(record.id, zone: record.zoneId)) ?? next
  }

  /// The windows of the page below show where it went.
  private func refile(as type: FileType) {
    guard type != record.fileType else { return }
    let (library, toasts, shown, renaming) = (library, toasts, record, renaming)
    let kind = t("kind." + describe(type.rawValue).id)
    let said = moved(to: type, kind: kind)
    dismiss()
    Task {
      let record = await renaming?.value ?? shown
      do {
        let server = library.server
        let id = try await server.refile(record, as: type)
        toasts.show(said, undoLabel: t("common.undo")) {
          guard let before = record.fileType else { return }
          Task {
            do {
              let moved = try await server.record(id, zone: record.zoneId)
              try await server.refile(moved, as: before)
            } catch { toasts.show(t("item.notMoved")) }
            library.changed()
          }
        }
      } catch { toasts.show(t("item.notMoved")) }
      library.changed()
    }
  }

  /// Whoever may read documents now reads this one, which nobody expects who only sorts.
  private func moved(to type: FileType, kind: String) -> String {
    let name = words.title(record)
    var said = t("item.moved", ["name": name, "kind": kind])
    guard let overview = library.overview, let zone = overview.zone(of: record) else { return said }
    let before = words.readers(readersOnce(record, in: zone, doors: overview.doors))
    let after = words.readers(
      readersOnce(record, as: type.rawValue, in: zone, doors: overview.doors))
    let opens = after.filter { !before.contains($0) }
    let closes = before.filter { !after.contains($0) }
    if !opens.isEmpty {
      said = t("item.movedOpens", ["name": name, "kind": kind, "names": words.list(opens)])
    } else if !closes.isEmpty {
      said = t("item.movedCloses", ["name": name, "kind": kind, "names": words.list(closes)])
    }
    return said
  }

  private var restoring: some View {
    VStack(spacing: 10) {
      Button(t("bin.restore")) {
        run(t("bin.restored", ["name": words.title(record)]), t("bin.notRestored")) {
          try await $0.restore(record)
        }
      }
      .buttonStyle(PrimaryButton())
      HoldButton(t("bin.hold")) {
        run(t("bin.erased"), t("bin.notErased")) { try await $0.erase(record) }
      }
    }
    .disabled(busy)
    .padding(.horizontal, 20).padding(.vertical, 12)
  }

  private func run(
    _ done: String, _ problem: String, _ work: @escaping (DataServer) async throws -> Void
  ) {
    busy = true
    Task {
      do {
        try await work(library.server)
        dismiss()
        toasts.show(done)
      } catch { toasts.show(problem) }
      busy = false
      library.changed()
    }
  }
}

/// The name of a file, which counts as soon as someone leaves the field.
private struct NameCard: View {
  let name: String
  let onRename: @MainActor (String) -> Void
  @State private var text: String
  @State private var kept: String
  @FocusState private var isTyping: Bool
  init(name: String, onRename: @escaping @MainActor (String) -> Void) {
    (self.name, self.onRename) = (name, onRename)
    _text = State(initialValue: name)
    _kept = State(initialValue: name)
  }
  var body: some View {
    HStack(spacing: 8) {
      Text(t("word.name")).font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
        .accessibilityHidden(true)
      TextField(t("word.name"), text: $text)
        .multilineTextAlignment(.trailing).font(tupaFont(17, .semibold))
        .submitLabel(.done).focused($isTyping)
        .frame(minHeight: TupaTokens.Size.control)
    }
    .contentShape(.rect)
    .onTapGesture { isTyping = true }
    .card(padding: 14)
    .onChange(of: isTyping) { _, isOn in if !isOn { save() } }
    // An undo or a failure brings the earlier name back.
    .onChange(of: name) { (text, kept) = (name, name) }
    // Closing the sheet leaves the field too.
    .onDisappear(perform: save)
  }
  private func save() {
    let title = String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(200))
    guard !title.isEmpty else { return text = kept }
    guard title != kept else { return }
    kept = title
    onRename(title)
  }
}

/// The kind that a file was given by itself, and the way to give it another one.
private struct KindCard: View {
  let type: FileType
  let onChange: @MainActor (FileType) -> Void
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    // The whole row opens the choice, also its name on the left.
    Menu {
      Picker(t("item.kind"), selection: Binding(get: { type }, set: { onChange($0) })) {
        ForEach(FileType.allCases, id: \.self) { type in
          MenuLabel(name(type), icon(type), scheme).tag(type)
        }
      }
    } label: {
      HStack(spacing: 8) {
        Text(t("item.kind")).font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
        Spacer(minLength: 14)
        TupaIconView(icon(type)).frame(width: 22, height: 22)
        Text(name(type)).font(tupaFont(17, .semibold))
        TupaIconView(.down).frame(width: 16, height: 16).foregroundStyle(.muted)
      }
      .frame(minHeight: TupaTokens.Size.control)
      .contentShape(.rect)
    }
    .accessibilityLabel(t("item.kind")).accessibilityValue(name(type))
    .card(padding: 14)
  }
  private func name(_ type: FileType) -> String { t("kind." + describe(type.rawValue).id) }
  private func icon(_ type: FileType) -> TupaIcon {
    TupaIcon(rawValue: describe(type.rawValue).icon) ?? .chip
  }
}

struct CardTitle: View {
  let title: String
  init(_ title: String) { self.title = title }
  var body: some View {
    Text(title).font(tupaFont(20, .bold, relativeTo: .title3)).accessibilityAddTraits(.isHeader)
  }
}

/// A name and what it says. Long words get the whole width below their name.
struct FactRow: View {
  let name: String
  let value: String
  var body: some View {
    ViewThatFits(in: .horizontal) {
      HStack(alignment: .firstTextBaseline, spacing: 16) {
        label
        Spacer(minLength: 0)
        Text(value).fixedSize()
      }
      VStack(alignment: .leading, spacing: 4) {
        label
        Text(value).frame(maxWidth: .infinity, alignment: .leading)
      }
    }
    .textSelection(.enabled)
    .accessibilityElement(children: .combine)
  }
  private var label: some View {
    Text(name).font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
  }
}

private struct FactsCard: View {
  let record: Record
  @Environment(\.words) private var words
  var body: some View {
    let name = words.title(record)
    let facts = facts(of: record.payload, comma: words.comma).filter { $0.value.string != name }
    let known = { (name: String) in facts.first { $0.path.last == name }?.value.string }
    let currency = known("currency")
    let (there, endsThere) = (known("timeZone"), known("endTimeZone"))
    if !facts.isEmpty {
      VStack(alignment: .leading, spacing: 12) {
        ForEach(Array(facts.enumerated()), id: \.offset) { _, fact in
          FactRow(name: words.field(fact), value: words.value(
            fact, currency: currency, zone: there, endZone: endsThere))
        }
      }
      .card()
    }
  }
}

/// The photo itself, or the way to open any other file.
private struct FileCard: View {
  let item: Item
  @State private var small: UIImage?
  @State private var picture: UIImage?
  @State private var opened: URL?
  @State private var loading = false
  @State private var failed = false
  @Environment(Library.self) private var library
  @Environment(Pictures.self) private var pictures
  @Environment(\.words) private var words

  var body: some View {
    VStack(alignment: .leading, spacing: 14) {
      if item.isPhoto {
        if let shown = picture ?? small ?? pictures.ready(item) {
          Button(action: open) {
            Image(uiImage: shown).resizable().scaledToFit()
              .clipShape(.rect(cornerRadius: 22, style: .continuous))
              .frame(maxWidth: .infinity)
          }
          .buttonStyle(PressButton())
          .accessibilityLabel(t("item.open"))
        } else {
          Thumb(item: item, radius: 22).frame(height: 220)
        }
      }
      SettingRow(
        Text(t("item.open")), detail: failed ? Text(t("item.fileFailed")) : nil,
        icon: item.isPhoto ? nil : TupaIcon(rawValue: describe(item.record.type).icon),
        isProblem: failed
      ) {
        Button(action: open) {
          TupaIconView(.right).frame(width: 22, height: 22).opacity(loading ? 0 : 1)
            .overlay { if loading { ProgressView() } }
        }
        .buttonStyle(SoftButton())
        .disabled(loading)
        .accessibilityLabel(t("item.open"))
      }
      .contentShape(.rect)
      .onTapGesture(perform: open)
    }
    .card(padding: 14)
    .quickLookPreview($opened)
    .onChange(of: opened) { old, new in
      if new == nil, let old {
        try? FileManager.default.removeItem(at: old.deletingLastPathComponent())
      }
    }
    .task {
      guard item.isPhoto, let hash = item.assetId else { return }
      small = await pictures.small(item)
      if let data = try? await library.server.file(hash, zone: item.record.zoneId) {
        let shown = await pagePicture(data)
        withAnimation(.easeOut(duration: 0.2)) { picture = shown }
      }
    }
  }

  /// iOS shows it, and offers to share or save it there.
  private func open() {
    guard !loading, let hash = item.assetId else { return }
    (loading, failed) = (true, false)
    Task {
      do {
        let data = try await library.server.file(hash, zone: item.record.zoneId)
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let file = folder.appending(path: fileName(words.title(item.record), data))
        try data.write(to: file, options: .completeFileProtection)
        opened = file
      } catch { failed = true }
      loading = false
    }
  }
}

/// iOS goes by the ending, so it follows what the bytes are.
private func fileName(_ name: String, _ data: Data) -> String {
  let safe = String(name.replacing("/", with: "-").replacing(":", with: "-").prefix(120))
  guard let mime = sniff(data), let type = UTType(mimeType: mime),
    let ending = type.preferredFilenameExtension
  else { return safe }
  if let own = UTType(filenameExtension: (safe as NSString).pathExtension), own.conforms(to: type) {
    return safe
  }
  return safe + "." + ending
}

private struct ReadersCard: View {
  let record: Record
  let zone: Inventory.Zone
  @State private var ending: Reader?
  @Environment(Library.self) private var library
  @Environment(Toasts.self) private var toasts
  @Environment(\.words) private var words

  var body: some View {
    let readers = library.overview?.readers(of: record) ?? []
    VStack(alignment: .leading, spacing: 12) {
      CardTitle(t("who.title"))
      if readers.isEmpty {
        Text(t(library.overview?.assistant == nil ? "who.private" : "who.privateButAssistant"))
          .foregroundStyle(.muted)
      }
      ForEach(readers, id: \.self) { reader in
        SettingRow(
          Text(words.reader(reader)), detail: Text(detail(reader, readers)), icon: reader.icon,
          hasLongAction: true
        ) {
          HoldButton(t("who.hold"), small: true) { end(reader) }
            .disabled(ending != nil).opacity(ending == reader ? 0.4 : 1)
            .accessibilityLabel("\(t("who.hold")): \(words.reader(reader))")
        }
      }
      if let host = library.overview?.assistant {
        SettingRow(
          Text(t("who.assistant")), detail: Text(t("who.assistantBody", ["host": host])),
          icon: .chat)
      }
    }
    .card()
    .animation(TupaTokens.Motion.morph, value: readers)
  }

  private func detail(_ reader: Reader, _ readers: [Reader]) -> String {
    var first =
      switch reader.can {
      case .edit: t("who.edit")
      case .view: t("who.view")
      case .suggest: t("who.suggest")
      case .fields:
        reader.fields.isEmpty
          ? t("who.part")
          : t("who.fields", ["fields": reader.fields.map(words.word).joined(separator: words.comma)])
      }
    if reader.isWaiting { first = t("who.waiting") }
    if let until = reader.until {
      first += "\n" + t("who.until", ["day": words.date(until)])
    }
    // Said before it happens, not after.
    if reader.via == nil { return first + "\n" + t("who.endsEverywhere") }
    // People are let into all of a trip, not into one plan.
    if let whole = zone.header, whole.id != record.id {
      first += "\n" + t("who.endsWhole", ["name": words.title(whole)])
    }
    if reader.via == .member, readers.contains(where: { $0.via == .link }) {
      return first + "\n" + t("who.endsLinks")
    }
    return first
  }

  private func end(_ reader: Reader) {
    ending = reader
    Task {
      do {
        try await library.server.end(reader, zone: zone.id)
        toasts.show(
          reader.via == .link ? t("who.endedLink") : t("who.ended", ["name": words.reader(reader)]))
        await library.load()
      } catch { toasts.show(t("who.failed")) }
      ending = nil
      library.changed()
    }
  }
}

private struct StateCard: View {
  let item: Item
  @State private var versions: String?
  @Environment(AccountStore.self) private var account
  @Environment(Library.self) private var library
  @Environment(\.words) private var words
  /// The first page of the history. More than these are "30+".
  private let firstPage = 30

  var body: some View {
    let record = item.record
    VStack(alignment: .leading, spacing: 12) {
      CardTitle(t("item.state"))
      FactRow(name: t("item.where"), value: account.server?.display ?? "")
      // Another kind makes a new record, which still says when the file came.
      if let added = instant(record.payload["addedAt"]?.string ?? record.createdAt) {
        FactRow(name: t("item.added"), value: words.moment(added))
      }
      if let changed = record.changed {
        FactRow(
          name: t(record.deleted ? "item.deleted" : "item.changed"), value: words.moment(changed))
      }
      FactRow(name: t("item.versions"), value: versions ?? " ")
      if item.record.fileType != nil, let folder = item.record.payload["folder"]?.string {
        FactRow(name: t("item.folder"), value: folder)
      }
      if let bytes = item.bytes { FactRow(name: t("item.size"), value: words.bytes(bytes)) }
    }
    .card()
    .task {
      guard let count = try? await library.server.versions(of: record), count > 0 else { return }
      versions = words.count(count) + (count < firstPage ? "" : "+")
    }
  }
}

private struct Original: View {
  let record: Record
  var body: some View {
    let text = Self.text(record)
    VStack(alignment: .leading, spacing: 14) {
      Text(t("item.originalBody")).foregroundStyle(.muted)
      Text(text).font(.system(.footnote, design: .monospaced))
        .textSelection(.enabled)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(.recess, in: .rect(cornerRadius: TupaTokens.Radius.field, style: .continuous))
      CopyButton(text: text).buttonStyle(SoftButton())
    }
    .card()
  }
  private static func text(_ record: Record) -> String {
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
    return (try? encoder.encode(record)).map { String(decoding: $0, as: UTF8.self) } ?? ""
  }
}

/// It says that it worked, because nothing else on the page changes.
struct CopyButton: View {
  let text: String
  @State private var copied = 0
  @State private var isDone = false
  var body: some View {
    Button(t(isDone ? "item.copied" : "item.copy")) {
      UIPasteboard.general.string = text
      copied += 1
    }
    .contentTransition(.opacity)
    .sensoryFeedback(.success, trigger: copied)
    .task(id: copied) {
      guard copied > 0 else { return }
      isDone = true
      try? await Task.sleep(for: .seconds(2))
      if !Task.isCancelled { isDone = false }
    }
  }
}

extension Reader {
  /// A link and a token work for anyone who holds them, like a key.
  var icon: TupaIcon {
    switch sort {
    case .person: .person
    case .link, .token: .key
    case .app: .assistant
    }
  }
}
