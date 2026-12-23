import HomeCore
import PhotosUI
import SwiftUI
import TupaAppUI
import TupaTokens
import TupaUI
import UniformTypeIdentifiers

/// Opens the photo library or the files of the phone, and gives the uploads a copy of each choice.
struct Adding: ViewModifier {
  enum Source { case photos, files }
  @Binding var source: Source?
  @Binding var preparing: Bool
  @State private var picked: [PhotosPickerItem] = []
  @Environment(Uploads.self) private var uploads
  @Environment(\.words) private var words

  private func shows(_ one: Source) -> Binding<Bool> {
    Binding {
      source == one
    } set: {
      if !$0, source == one { source = nil }
    }
  }

  func body(content: Content) -> some View {
    content
      // The original, with the place and the time in it.
      .photosPicker(
        isPresented: shows(.photos), selection: $picked, matching: .any(of: [.images, .videos]),
        preferredItemEncoding: .current
      )
      .fileImporter(
        isPresented: shows(.files), allowedContentTypes: [.item], allowsMultipleSelection: true
      ) { result in
        if case .success(let files) = result { take(files) }
      }
      .onChange(of: picked) {
        guard !picked.isEmpty else { return }
        let photos = picked
        picked = []
        take(photos)
      }
  }

  private func take(_ photos: [PhotosPickerItem]) {
    if !preparing { uploads.begin() }
    preparing = true
    Task {
      // One after another, because each is copied once before it is sent.
      for photo in photos {
        if let file = try? await photo.loadTransferable(type: PickedFile.self) {
          add(file.url)
        } else {
          uploads.miss(words.typeName("tupa.photo"))
        }
      }
      preparing = false
    }
  }

  private func take(_ files: [URL]) {
    if !preparing { uploads.begin() }
    preparing = true
    Task {
      for file in files {
        if let copy = await PickedFile.copy(opening: file) {
          add(copy)
        } else {
          uploads.miss(file.lastPathComponent)
        }
      }
      preparing = false
    }
  }

  private func add(_ file: URL) {
    do { try uploads.add(file, name: file.lastPathComponent) } catch {
      uploads.miss(file.lastPathComponent)
    }
    try? FileManager.default.removeItem(at: file.deletingLastPathComponent())
  }
}

/// A copy that belongs to this app, in a folder of its own so that it keeps its name.
nonisolated private struct PickedFile: Transferable {
  let url: URL
  static var transferRepresentation: some TransferRepresentation {
    FileRepresentation(importedContentType: .image) { try Self(url: copy($0.file)) }
    FileRepresentation(importedContentType: .movie) { try Self(url: copy($0.file)) }
  }
  static func copy(_ file: URL) throws -> URL {
    let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let copy = folder.appending(path: file.lastPathComponent)
    try FileManager.default.copyItem(at: file, to: copy)
    return copy
  }
  /// The same for a file of another app, which may first have to come from a cloud.
  @concurrent static func copy(opening file: URL) async -> URL? {
    let isOpen = file.startAccessingSecurityScopedResource()
    defer { if isOpen { file.stopAccessingSecurityScopedResource() } }
    var copied: URL?
    NSFileCoordinator().coordinate(readingItemAt: file, error: nil) { copied = try? copy($0) }
    return copied
  }
}

/// How far the files are, and what became of those that did not make it.
struct UploadCard: View {
  let preparing: Bool
  @Environment(Uploads.self) private var uploads
  @Environment(Library.self) private var library
  @Environment(Toasts.self) private var toasts
  @Environment(\.words) private var words
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  private var isBusy: Bool { uploads.waiting > 0 || preparing }

  var body: some View {
    VStack(spacing: 0) {
      if isBusy || !uploads.failures.isEmpty {
        VStack(alignment: .leading, spacing: 14) {
          if isBusy { status }
          if uploads.stopped == .full {
            Button(t("home.retry")) { uploads.resume() }.buttonStyle(SoftButton())
          }
          if !uploads.failures.isEmpty { failures }
        }
        .card()
        .padding(.top, 24)
        .transition(.opacity)
      }
    }
    .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: isBusy)
    .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: uploads.failures)
    .onChange(of: isBusy) {
      guard !isBusy else { return }
      // The numbers of the page follow at once, together with the words that say it is done.
      library.changed()
      let (added, known) = (uploads.added, uploads.known)
      if known == 0, added > 0 {
        toasts.show(t("upload.done", ["count": added]))
      } else if added == 0, known > 0 {
        toasts.show(t("upload.known", ["count": known]))
      } else if added > 0 {
        toasts.show(t("upload.doneKnown", ["added": added, "known": known]))
      }
    }
  }

  private var status: some View {
    let done = uploads.added + uploads.known
    let count = ["count": uploads.waiting]
    let (title, detail) =
      switch uploads.stopped {
      case .offline: (t.pieces("upload.offline", count), t("upload.offlineBody"))
      case .full: (t.pieces("upload.full"), t("upload.fullBody", count))
      case .signedOut: (t.pieces("upload.signedOut"), t("upload.kept"))
      case nil:
        uploads.waiting == 0
          ? (t.pieces("upload.preparing"), "")
          : (
            t.pieces("upload.adding", ["at": done + 1, "all": done + uploads.waiting]),
            t("upload.left", ["size": words.bytes(uploads.bytes)])
          )
      }
    return VStack(alignment: .leading, spacing: 4) {
      Sentence(title) { _ in EmptyView() }.font(tupaFont(19, .medium, relativeTo: .title3))
      if !detail.isEmpty {
        Text(detail).font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
      }
    }
    .monospacedDigit()
  }

  @ViewBuilder private var failures: some View {
    Sentence(t.pieces("upload.failed", ["count": uploads.failures.count])) { _ in EmptyView() }
      .font(tupaFont(19, .medium, relativeTo: .title3))
    ForEach(uploads.failures.prefix(5)) { failure in
      VStack(alignment: .leading, spacing: 4) {
        Text(failure.name).lineLimit(1).truncationMode(.middle)
        Text(t("upload.\(failure.reason.rawValue)", ["size": words.bytes(uploads.limit ?? 0)]))
          .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
      }
    }
    if uploads.failures.count > 5 {
      Text("+\(uploads.failures.count - 5)").foregroundStyle(.muted)
    }
    HStack(spacing: 10) {
      if uploads.failures.contains(where: { $0.reason == .refused }) {
        Button(t("home.retry")) { uploads.retry() }
      }
      Button(t("upload.skip")) { uploads.dismiss() }
    }
    .buttonStyle(SoftButton())
  }
}
