import HomeCore
import PhotosUI
import SwiftUI
import TupaAppUI
import TupaTokens
import TupaUI
import UniformTypeIdentifiers

/// Asks where something comes from, never what it is. Every kind of file finds its own place, so a
/// new kind needs nothing here.
struct Adding: ViewModifier {
  @Binding var isOpen: Bool
  @Binding var preparing: Bool
  @Environment(Uploads.self) private var uploads
  @Environment(\.words) private var words

  func body(content: Content) -> some View {
    content.sheet(isPresented: $isOpen) { AddSheet(onPhotos: take, onFiles: take) }
  }

  private func take(_ photos: [PHPickerResult]) {
    if !preparing { uploads.begin() }
    preparing = true
    Task {
      // One after another, because each is copied once before it is sent.
      for photo in photos {
        if let copy = await PickedFile.copy(from: photo.itemProvider) {
          add(copy)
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

/// The two places where an iPhone keeps things. The library is open already, and iOS shows it by
/// itself, so this app sees only what was chosen and needs no permission.
private struct AddSheet: View {
  let onPhotos: ([PHPickerResult]) -> Void
  let onFiles: ([URL]) -> Void
  @State private var picked: [PHPickerResult] = []
  @State private var showsFiles = false
  @Environment(\.dismiss) private var dismiss
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      SheetTitle(t("nav.add"), close: t("common.close"))
      Button {
        showsFiles = true
      } label: {
        HStack(spacing: 14) {
          TupaIconView(.receipt).frame(width: 26, height: 26)
          Text(t("nav.fromFiles")).font(tupaFont(17, .semibold))
          Spacer(minLength: 0)
          TupaIconView(.right).frame(width: 20, height: 20).foregroundStyle(.muted)
        }
        .card(padding: 18)
      }
      .buttonStyle(PressButton())
      .padding(.horizontal, 14).padding(.top, 14)
      CardTitle(t("nav.recent")).padding(.leading, 26).padding(.top, 24).padding(.bottom, 10)
      PhotoLibrary(picked: $picked)
        .frame(maxHeight: .infinity)
        .clipShape(.rect(topLeadingRadius: 26, topTrailingRadius: 26, style: .continuous))
        .ignoresSafeArea(edges: .bottom)
      // Below the library and not over it, because its own controls stand at its lower edge.
      if !picked.isEmpty {
        Button(t("nav.take", ["count": picked.count])) {
          onPhotos(picked)
          dismiss()
        }
        .buttonStyle(PrimaryButton())
        .monospacedDigit()
        .padding(.horizontal, 20).padding(.vertical, 12)
        .transition(.opacity)
      }
    }
    .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: picked.isEmpty)
    .fileImporter(
      isPresented: $showsFiles, allowedContentTypes: [.item], allowsMultipleSelection: true
    ) { result in
      guard case .success(let files) = result, !files.isEmpty else { return }
      onFiles(files)
      dismiss()
    }
    .font(tupaFont(17)).foregroundStyle(.ink).tint(.ink)
    .coversPicture()
    .glassSheet()
  }
}

/// The library, as a part of the sheet. SwiftUI's inline `PhotosPicker` takes over the sheet around
/// it once it has loaded: the sheet grows under the status bar and can no longer be closed. As the
/// child of a plain controller the picker leaves the sheet alone.
private struct PhotoLibrary: UIViewControllerRepresentable {
  @Binding var picked: [PHPickerResult]

  func makeUIViewController(context: Context) -> UIViewController {
    var configuration = PHPickerConfiguration()
    configuration.filter = .any(of: [.images, .videos])
    configuration.selection = .continuous
    configuration.selectionLimit = 0
    // The original, with the place and the time in it.
    configuration.preferredAssetRepresentationMode = .current
    configuration.disabledCapabilities = [.selectionActions]
    let picker = PHPickerViewController(configuration: configuration)
    picker.delegate = context.coordinator
    let plain = UIViewController()
    plain.addChild(picker)
    // Its check marks are white and lie on this color, and its links are written in it.
    picker.view.tintColor = UIColor { traits in
      let stone = Color.stone
      return UIColor(traits.userInterfaceStyle == .dark ? stone.mix(with: .white, by: 0.35) : stone)
    }
    picker.view.frame = plain.view.bounds
    picker.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    plain.view.addSubview(picker.view)
    picker.didMove(toParent: plain)
    return plain
  }

  func updateUIViewController(_ plain: UIViewController, context: Context) {}
  func makeCoordinator() -> Coordinator { Coordinator(picked: $picked) }

  final class Coordinator: PHPickerViewControllerDelegate {
    @Binding var picked: [PHPickerResult]
    init(picked: Binding<[PHPickerResult]>) { _picked = picked }
    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
      picked = results
    }
  }
}

/// A copy that belongs to this app, in a folder of its own so that it keeps its name.
nonisolated private enum PickedFile {
  static func copy(_ file: URL) throws -> URL {
    let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let copy = folder.appending(path: file.lastPathComponent)
    try FileManager.default.copyItem(at: file, to: copy)
    return copy
  }
  /// The same for something from the library. iOS takes its own file back when the closure ends.
  static func copy(from provider: NSItemProvider) async -> URL? {
    let types: [UTType] = [.image, .movie]
    guard
      let type = types.first(where: { provider.hasItemConformingToTypeIdentifier($0.identifier) })
    else { return nil }
    return await withCheckedContinuation { done in
      _ = provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { file, _ in
        done.resume(returning: file.flatMap { try? copy($0) })
      }
    }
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
  let onBin: () -> Void
  @Environment(Uploads.self) private var uploads
  @Environment(Library.self) private var library
  @Environment(Toasts.self) private var toasts
  @Environment(\.words) private var words
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var showsAllFailures = false

  private var isBusy: Bool { uploads.waiting > 0 || preparing }

  var body: some View {
    VStack(spacing: 0) {
      if isBusy || !uploads.failures.isEmpty {
        VStack(alignment: .leading, spacing: 14) {
          if isBusy { status }
          if uploads.stopped == .full {
            HStack(spacing: 10) {
              Button(t("nav.bin"), action: onBin)
              Button(t("home.retry")) { uploads.resume() }
            }
            .buttonStyle(SoftButton())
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
    // Erasing makes room, so files that wait for it try again.
    .onChange(of: library.version) {
      if uploads.stopped == .full { uploads.resume() }
    }
    .onChange(of: isBusy) {
      guard !isBusy else { return }
      // The numbers of the page follow at once, together with the words that say it is done.
      library.changed()
      let (added, known) = (uploads.added, uploads.known)
      if added == 0 {
        if known == 1, let name = uploads.knownName {
          // One file says which it is, so that nobody looks for it.
          toasts.show(t("upload.knownOne", ["name": name]))
        } else if known > 0 {
          toasts.show(t("upload.known", ["count": known]))
        }
        return
      }
      let done =
        known == 0
        ? t("upload.done", ["count": added])
        : t("upload.doneKnown", ["added": added, "known": known])
      let names = words.readers(library.overview?.readers(ofNew: uploads.types) ?? [])
      let said =
        names.isEmpty
        ? done : t("upload.opens", ["done": done, "count": added, "names": words.list(names)])
      let (uploads, library, toasts, fresh) = (uploads, library, toasts, uploads.fresh)
      toasts.show(said, undoLabel: t("common.undo")) {
        Task {
          do { try await uploads.undo(fresh) } catch { toasts.show(t("bin.notMoved")) }
          library.changed()
        }
      }
    }
  }

  private var status: some View {
    let done = uploads.added + uploads.known
    let count = ["count": uploads.waiting]
    let (title, detail) =
      switch uploads.stopped {
      case .offline: (t.pieces("upload.offline", count), t("upload.offlineBody"))
      case .full:
        (t.pieces("upload.full"), t("upload.fullBody", count) + words.gap + t("upload.binToo"))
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
    ForEach(uploads.failures.prefix(showsAllFailures ? .max : 5)) { failure in
      VStack(alignment: .leading, spacing: 4) {
        Text(failure.name).lineLimit(1).truncationMode(.middle)
        Text(t("upload.\(failure.reason.rawValue)", ["size": words.bytes(uploads.limit ?? 0)]))
          .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
      }
    }
    if uploads.failures.count > 5, !showsAllFailures {
      Button {
        showsAllFailures = true
      } label: {
        Text("+\(uploads.failures.count - 5)").underline().foregroundStyle(.muted)
          .frame(minWidth: 44, minHeight: 44, alignment: .leading).contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityLabel("\(t("nav.more")): \(uploads.failures.count - 5)")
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
