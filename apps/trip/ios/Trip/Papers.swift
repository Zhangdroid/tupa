import PhotosUI
import QuickLook
import SwiftUI
import TripCore
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI
import UniformTypeIdentifiers

/// The tickets of a plan or an idea, or the receipts of an expense, and the way to add one.
struct Papers: View {
  /// They change while the sheet is open.
  let before: TripPlan
  let of: String
  let receipt: Bool
  @State private var showsPhotos = false
  @State private var showsFiles = false
  @State private var picked: [PhotosPickerItem] = []
  @State private var busy = false
  @Environment(RecordStore.self) private var store
  @Environment(Toasts.self) private var toasts

  init(plan: TripPlan, of: String, receipt: Bool = false) {
    (before, self.of, self.receipt) = (plan, of, receipt)
  }
  private var plan: TripPlan { store.plan(before.id) ?? before }

  var body: some View {
    let papers = plan.papers(of: of)
    VStack(alignment: .leading, spacing: 8) {
      ForEach(papers) { paper in
        HStack(spacing: 4) {
          OpenPaper(paper: paper, zone: plan.zoneId) {
            HStack(spacing: 12) {
              PaperFace(paper: paper, zone: plan.zoneId)
              Text(paper.title).fontWeight(.semibold).multilineTextAlignment(.leading)
              Spacer(minLength: 0)
            }
            .contentShape(.rect)
          }
          .buttonStyle(.plain)
          if !plan.readOnly {
            Button {
              remove(paper)
            } label: {
              IconLabel(t("paper.remove", ["title": paper.title]), .trash, size: 22)
                .foregroundStyle(.muted).frame(width: 44, height: 44).contentShape(.rect)
            }
            .buttonStyle(.plain)
          }
        }
        .padding(8)
        .background(.field, in: .rect(cornerRadius: 22, style: .continuous))
      }
      if !plan.readOnly { add }
    }
    .photosPicker(
      isPresented: $showsPhotos, selection: $picked, matching: .images,
      preferredItemEncoding: .compatible
    )
    .fileImporter(
      isPresented: $showsFiles, allowedContentTypes: [.pdf, .image], allowsMultipleSelection: true
    ) { result in
      guard case .success(let files) = result, !files.isEmpty else { return }
      Task {
        busy = true
        var read: [PickedPaper] = []
        for file in files { if let paper = await PickedFile.read(file) { read.append(paper) } }
        keep(read, of: files.count)
      }
    }
    .task(id: picked) {
      guard !picked.isEmpty else { return }
      busy = true
      var read: [PickedPaper] = []
      for item in picked {
        if let photo = try? await item.loadTransferable(type: PickedPhoto.self),
          let paper = photo.paper
        {
          read.append(paper)
        }
      }
      let count = picked.count
      picked = []
      keep(read, of: count)
    }
  }

  private var add: some View {
    Menu {
      Button(t("paper.fromPhotos")) { showsPhotos = true }
      Button(t("paper.fromFiles")) { showsFiles = true }
    } label: {
      HStack(spacing: 14) {
        TupaIconView(receipt ? .receipt : .ticket).frame(width: 24).frame(width: 40)
        Text(t(receipt ? "paper.addReceipt" : "paper.add")).fontWeight(.semibold)
        Spacer(minLength: 0)
        if busy { ProgressView() }
      }
      .frame(minHeight: 52).contentShape(.rect)
    }
    .buttonStyle(.plain)
    .disabled(busy)
  }

  private func keep(_ files: [PickedPaper], of count: Int) {
    busy = false
    guard !files.isEmpty else { return toasts.show(t("paper.refused")) }
    do {
      let undo = try store.addPapers(files, to: of, in: plan.trip)
      if files.count < count { return toasts.show(t("paper.refused")) }
      toasts.show(t("paper.added", ["count": count]), undoLabel: t("common.undo")) { try? undo() }
    } catch {
      toasts.show(t("paper.failed"))
    }
  }

  private func remove(_ paper: Paper) {
    do {
      let undo = try store.remove(paper.id, from: plan.trip)
      toasts.show(t("paper.removed", ["title": paper.title]), undoLabel: t("common.undo")) {
        try? undo()
      }
    } catch {
      toasts.show(t("paper.failed"))
    }
  }
}

/// Opens a ticket as iOS shows it: with its pages, and as large as two fingers make it.
struct OpenPaper<Label: View>: View {
  let paper: Paper
  let zone: String
  @ViewBuilder let label: Label
  @State private var opened: URL?
  @Environment(RecordStore.self) private var store
  @Environment(Toasts.self) private var toasts

  var body: some View {
    Button {
      Task { await open() }
    } label: {
      label
    }
    .quickLookPreview($opened)
    .onChange(of: opened) { old, new in
      if new == nil, let old {
        try? FileManager.default.removeItem(at: old.deletingLastPathComponent())
      }
    }
  }

  private func open() async {
    guard let data = await store.file(paper.assetId, in: zone) else {
      return toasts.show(t("paper.away"))
    }
    do {
      let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      // The name stands above it, and its ending says how to show it.
      let name = paper.title.replacing("/", with: "-")
      let ending = UTType(mimeType: paper.mime)?.preferredFilenameExtension ?? "pdf"
      let file = folder.appending(path: (name.isEmpty ? t("paper.title") : name) + "." + ending)
      try data.write(to: file, options: .completeFileProtection)
      opened = file
    } catch {
      toasts.show(t("paper.failed"))
    }
  }
}

private struct PaperFace: View {
  let paper: Paper
  let zone: String
  @State private var picture: UIImage?
  @Environment(RecordStore.self) private var store

  var body: some View {
    ZStack {
      Rectangle().fill(.ink.opacity(0.08))
      if let picture {
        Image(uiImage: picture).resizable().scaledToFill()
      } else {
        TupaIconView(.ticket).frame(width: 22, height: 22)
      }
    }
    .frame(width: 48, height: 48)
    .clipShape(.rect(cornerRadius: 14, style: .continuous))
    .accessibilityHidden(true)
    .task(id: paper.assetId) {
      guard paper.isPicture, let data = await store.file(paper.assetId, in: zone) else { return }
      picture = await UIImage(data: data)?.byPreparingThumbnail(ofSize: .init(width: 144, height: 144))
    }
  }
}

extension View {
  /// Tickets are needed where there is no connection, so they come to the phone with the trip.
  func keepsPapers(of plan: TripPlan) -> some View { modifier(KeepPapers(plan: plan)) }
}

private struct KeepPapers: ViewModifier {
  let plan: TripPlan
  @Environment(RecordStore.self) private var store

  func body(content: Content) -> some View {
    let wanted = plan.phase == .past ? [] : plan.papers.map(\.assetId)
    content.task(id: wanted) {
      for asset in wanted { _ = await store.file(asset, in: plan.zoneId) }
    }
  }
}

/// A photo of the library with its name. Drawn again it is a JPEG, which every browser can show.
nonisolated private struct PickedPhoto: Transferable {
  let paper: PickedPaper?
  static var transferRepresentation: some TransferRepresentation {
    FileRepresentation(importedContentType: .image) { received in
      Self(paper: PickedFile.picture(received.file))
    }
  }
}

nonisolated private enum PickedFile {
  static func picture(_ file: URL) -> PickedPaper? {
    (try? Data(contentsOf: file)).flatMap { OwnPicture($0) }
      .map { PickedPaper(name: file.lastPathComponent, mime: "image/jpeg", file: $0.file) }
  }

  /// A file of another app, which may first have to come from a cloud. Nil when it is too large, or
  /// not one of the kinds that can be shown.
  @concurrent static func read(_ file: URL) async -> PickedPaper? {
    let isOpen = file.startAccessingSecurityScopedResource()
    defer { if isOpen { file.stopAccessingSecurityScopedResource() } }
    var paper: PickedPaper?
    NSFileCoordinator().coordinate(readingItemAt: file, error: nil) { file in
      let known = try? file.resourceValues(forKeys: [.contentTypeKey, .fileSizeKey])
      guard let known, (known.fileSize ?? 0) <= Paper.bytes else { return }
      if known.contentType?.conforms(to: .pdf) == true {
        paper = (try? Data(contentsOf: file)).map {
          PickedPaper(name: file.lastPathComponent, mime: "application/pdf", file: $0)
        }
      } else {
        paper = picture(file)
      }
    }
    return paper
  }
}
