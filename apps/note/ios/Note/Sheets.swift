import NoteCore
import SwiftUI
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI
import UniformTypeIdentifiers

/// Finds anything of this person. Without a search it shows the last ones of each kind.
struct ThingsSheet: View {
  let choose: (Thing) -> Void
  @Environment(Shelf.self) private var shelf
  @Environment(\.dismiss) private var dismiss
  @State private var q = ""
  @State private var kind: ThingKind?
  @FocusState private var isSearching: Bool

  /// What people put into notes most stands first.
  private static let order: [ThingKind] = [.trip, .photo, .note, .book, .plan, .place, .person]
  private var found: [Thing] {
    findThings(shelf.library.things.values.filter { $0.id != shelf.open.last?.id }, q) {
      words.searchWords($0) + [t("insert.all.\($0.kind.rawValue)")]
    }
  }

  var body: some View {
    let found = found
    let isSearch = !q.allSatisfy(\.isWhitespace)
    GlassSheet(
      kind != nil && !isSearch ? t("insert.all.\(kind!.rawValue)") : t("insert.title"),
      close: t("common.close")
    ) {
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 4) {
          SearchField(t("insert.search"), text: $q, isActive: $isSearching, clear: t("insert.clear"))
            .padding(.bottom, 12)
          if isSearch {
            if found.isEmpty {
              EmptyNote(t("insert.nothing", ["q": q.trimmingCharacters(in: .whitespaces)]))
            }
            rows(found)
          } else if let kind {
            Button { self.kind = nil } label: {
              HStack(spacing: 6) {
                TupaIconView(.left).frame(width: 18, height: 18)
                Text(t("insert.everything"))
              }
            }
            .buttonStyle(QuietButton())
            rows(found.filter { $0.kind == kind })
          } else if found.isEmpty {
            EmptyNote(t("insert.empty"))
          } else {
            all(found)
          }
        }
        .padding(.horizontal, 20).padding(.vertical, 12)
      }
      .scrollIndicators(.hidden).scrollDismissesKeyboard(.immediately)
    }
  }
  private func rows(_ things: [Thing]) -> some View {
    ForEach(things) { thing in
      Button {
        choose(thing)
        dismiss()
      } label: { ThingRow(thing: thing) }
      .buttonStyle(RowButton())
    }
  }
  private func all(_ found: [Thing]) -> some View {
    let kinds = Dictionary(grouping: found, by: \.kind)
    let order = Self.order + ThingKind.allCases.filter { !Self.order.contains($0) }
    return ForEach(order.filter { kinds[$0] != nil }, id: \.self) { kind in
      let some = kinds[kind]!
      HStack {
        Text(t("insert.all.\(kind.rawValue)")).font(tupaFont(20, .bold, relativeTo: .title3))
          .accessibilityAddTraits(.isHeader)
        Spacer()
        if some.count > 3 {
          Button { self.kind = kind } label: {
            HStack(spacing: 4) {
              Text(t("insert.more", ["count": some.count])).fontWeight(.semibold)
              TupaIconView(.right).frame(width: 18, height: 18)
            }
            .frame(minHeight: 44).contentShape(.rect)
          }
          .buttonStyle(PressButton())
        }
      }
      .padding(.top, 14)
      rows(Array(some.prefix(3)))
    }
  }
}

/// Gives a note to someone else: as a message, as a file or on paper. It changes nothing in Tupa.
struct SendSheet: View {
  let draft: Draft
  let title: String
  @Environment(Shelf.self) private var shelf
  @Environment(\.dismiss) private var dismiss
  @State private var parcel: Parcel?
  @State private var isSaving = false
  private struct Parcel: Identifiable {
    let id = UUID()
    let items: [Any]
  }

  private var name: String { title.isEmpty || title == "…" ? t("send.name") : title }
  private func nameOf(along: Bool) -> (Ref, String) -> String {
    { ref, before in
      guard let thing = shelf.library.things[ref.id] else { return before }
      let facts = words.facts(thing).joined(separator: ", ")
      if thing.kind == .photo { return along && thing.title.isEmpty ? "" : words.name(thing) }
      return thing.kind == .trip && !facts.isEmpty ? "\(words.name(thing)) (\(facts))" : words.name(thing)
    }
  }

  var body: some View {
    GlassSheet(t("send.title"), close: t("common.close")) {
      VStack(spacing: 12) {
        Button(t("send.send")) { Task { await send() } }.buttonStyle(PrimaryButton())
        Group {
          Button(t("send.copy")) {
            UIPasteboard.general.string = message(draft, nameOf: nameOf(along: false))
            shelf.toasts.show(t("send.copied"))
            dismiss()
          }
          Button(t("send.save")) { isSaving = true }
          Button(t("send.print"), action: printOut)
        }
        .buttonStyle(SoftButton())
        Spacer(minLength: 0)
      }
      .padding(20)
    }
    .presentationDetents([.height(340), .large])
    .sheet(item: $parcel) { Share(items: $0.items) }
    .fileExporter(
      isPresented: $isSaving,
      item: Data((markdown(draft, nameOf: nameOf(along: false)) + "\n").utf8),
      contentTypes: [UTType("net.daringfireball.markdown") ?? .plainText],
      defaultFilename: (fileName(name).isEmpty ? "Note" : fileName(name)) + ".md"
    ) { result in
      if case .failure = result { shelf.toasts.show(t("send.failed")) } else { dismiss() }
    }
  }

  private func send() async {
    var photos: [UIImage] = []
    // What a chat takes at once.
    for ref in Ref.all(in: draft.content) where photos.count < 10 {
      guard let thing = shelf.library.things[ref.id], thing.kind == .photo, let file = thing.file,
        let data = await shelf.store.file(file, in: thing.ref.zoneId), let image = UIImage(data: data)
      else { continue }
      photos.append(image)
    }
    parcel = Parcel(items: [message(draft, nameOf: nameOf(along: !photos.isEmpty))] + photos)
  }
  private func printOut() {
    let page = UISimpleTextPrintFormatter(attributedText: printed)
    page.perPageContentInsets = UIEdgeInsets(top: 56, left: 56, bottom: 56, right: 56)
    let printer = UIPrintInteractionController.shared
    let info = UIPrintInfo.printInfo()
    (info.jobName, info.outputType) = (name, .general)
    (printer.printInfo, printer.printFormatter) = (info, page)
    printer.present(animated: true)
  }
  /// The words as they look in the note, black on white.
  private var printed: NSAttributedString {
    let ink = Ink(
      chip: { _, _, _ in NSTextAttachment() }, height: { _ in 0 })
    let all = NSMutableAttributedString()
    var lines = Page(draft.content).lines
    if !draft.title.isEmpty { lines.insert(Line(.heading(1), [Run(draft.title)]), at: 0) }
    for (index, line) in lines.enumerated() {
      var one = line
      one.runs = line.runs.map { run in
        run.record.map { Run(nameOf(along: false)($0, run.text), run.style.union(.bold)) } ?? run
      }
      switch line.kind {
      case .card(let ref):
        (one.kind, one.runs) = (.text, [Run(nameOf(along: false)(ref, line.words), .bold)])
      case .task(let done): one.runs.insert(Run(done ? "☑ " : "☐ "), at: 0)
      case .point: one.runs.insert(Run("• "), at: 0)
      case .number(let number): one.runs.insert(Run("\(number). "), at: 0)
      case .rule: (one.kind, one.runs) = (.text, [Run("———")])
      case .table(let table):
        (one.kind, one.runs) = (
          .text,
          [
            Run(
              table.rows.map { $0.map { $0.map(\.text).joined() }.joined(separator: "  |  ") }
                .joined(separator: "\n"))
          ]
        )
      default: break
      }
      let text = ink.text(one)
      text.addAttribute(
        .paragraphStyle,
        value: Ink.paragraph(
          one, before: index > 0 ? lines[index - 1] : nil,
          after: index + 1 < lines.count ? lines[index + 1] : nil),
        range: NSRange(location: 0, length: text.length))
      text.addAttribute(
        .foregroundColor, value: UIColor.black, range: NSRange(location: 0, length: text.length))
      all.append(text)
    }
    return all
  }

  private struct Share: UIViewControllerRepresentable {
    let items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController {
      UIActivityViewController(activityItems: items, applicationActivities: nil)
    }
    func updateUIViewController(_ share: UIActivityViewController, context: Context) {}
  }
}

/// What the note said before. Of every pause in the writing a few are shown.
struct VersionsSheet: View {
  let desk: Desk
  @Environment(Shelf.self) private var shelf
  @Environment(\.dismiss) private var dismiss
  @State private var found: [Version]?
  @State private var isFailed = false

  var body: some View {
    // The first one is what stands on the page.
    let earlier = (found ?? []).dropFirst()
    GlassSheet(t("versions.title"), close: t("common.close")) {
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 14) {
          ForEach(earlier) { version in
            VStack(alignment: .leading, spacing: 10) {
              HStack {
                Text(words.moment(version.time)).font(tupaFont(17, .bold))
                  .accessibilityAddTraits(.isHeader)
                Spacer()
                Button(t("versions.take")) {
                  desk.take(version.draft)
                  shelf.toasts.show(t("versions.back"), undoLabel: t("common.undo")) {
                    desk.paper.undoLast()
                  }
                  dismiss()
                }
                .buttonStyle(QuietButton())
              }
              if !version.draft.title.isEmpty { Text(version.draft.title).fontWeight(.semibold) }
              Preview(lines: Page(version.draft.content).lines, most: 9)
                .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
            }
            .card()
          }
          if found == nil, !isFailed {
            ProgressView().frame(maxWidth: .infinity).padding(40)
          } else if earlier.isEmpty {
            EmptyNote(t(isFailed ? "versions.failed" : "versions.none"))
          }
        }
        .padding(20)
      }
      .scrollIndicators(.hidden)
    }
    .task {
      guard let id = desk.id else { return found = [] }
      do {
        let all = try await shelf.history(of: id) { versions(of: $0).count <= 20 }
        found = versions(of: all)
      } catch { isFailed = true }
    }
  }
}

/// Chooses files of another app and makes notes of them.
struct BringButton: View {
  @Environment(Shelf.self) private var shelf
  @State private var isChoosing = false
  @State private var isBusy = false
  var body: some View {
    Button(t(isBusy ? "bring.busy" : "bring.choose")) { isChoosing = true }
      .buttonStyle(SoftButton()).disabled(isBusy)
      .fileImporter(
        isPresented: $isChoosing,
        allowedContentTypes: [
          .plainText, UTType("net.daringfireball.markdown") ?? .plainText, .image,
        ], allowsMultipleSelection: true
      ) { result in
        guard case .success(let places) = result, !places.isEmpty else { return }
        Task { await bring(places) }
      }
  }
  private func bring(_ places: [URL]) async {
    isBusy = true
    defer { isBusy = false }
    let files = await Task.detached {
      places.compactMap { place -> BroughtFile? in
        let isOurs = place.startAccessingSecurityScopedResource()
        defer { if isOurs { place.stopAccessingSecurityScopedResource() } }
        guard let data = try? Data(contentsOf: place) else { return nil }
        let changed = try? place.resourceValues(forKeys: [.contentModificationDateKey])
        return BroughtFile(
          name: place.lastPathComponent, data: data,
          changed: changed?.contentModificationDate ?? .now)
      }
    }.value
    var result = await shelf.store.bring(files) { try await shelf.addPhoto($0) }
    result.failed += places.count - files.count
    let ids = result.ids
    if ids.isEmpty { return shelf.toasts.show(t(result.known > 0 ? "bring.known" : "bring.failed")) }
    shelf.toasts.show(
      result.failed > 0
        ? t("bring.some", ["count": ids.count, "failed": result.failed])
        : t("bring.done", ["count": ids.count]), undoLabel: t("common.undo")
    ) {
      shelf.attempt { try shelf.store.write(shelf.store.home!, ids.map { .remove(id: $0) }) }
    }
  }
}

/// A way in for notes from elsewhere, in the settings.
struct BringCard: View {
  var body: some View {
    SettingsCard(t("bring.title"), detail: t("bring.body")) { BringButton() }
  }
}
