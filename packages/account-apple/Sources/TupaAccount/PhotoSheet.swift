#if os(iOS)
  import ImageIO
  import PhotosUI
  import SwiftUI
  import TupaTokens
  import TupaUI

  /// Chooses, moves and removes the photo of the person. Its parts keep their places at every step.
  struct PhotoSheet: View {
    @Environment(AccountStore.self) private var account
    @Environment(\.dismiss) private var dismiss
    @State private var item: PhotosPickerItem?
    @State private var picture: UIImage?
    @State private var crop = Crop(x: 0.5, y: 0.5, zoom: 1)
    @State private var problem: LocalizedStringResource?
    @State private var busy = false
    private let width: CGFloat = 240

    var body: some View {
      VStack(spacing: 20) {
        Text(accountText("Your photo")).font(tupaFont(20, .semibold, relativeTo: .title3))
          .accessibilityAddTraits(.isHeader)
        Group {
          if let picture {
            CropFrame(picture: picture, crop: $crop, width: width)
          } else {
            AccountAvatar(size: width)
          }
        }
        .frame(width: width, height: width)
        Text(problem ?? (picture == nil ? " " : accountText("Drag and pinch until it fits.")))
          .font(tupaFont(14, relativeTo: .footnote))
          .foregroundStyle(problem == nil ? .muted : .danger)
          .lineLimit(2, reservesSpace: true).multilineTextAlignment(.center)
        VStack(spacing: 8) {
          if picture == nil {
            PhotosPicker(selection: $item, matching: .images) { Text(accountText("Choose a photo")) }
              .buttonStyle(PrimaryButton())
            if account.user?.photo != nil {
              HoldButton(String(localized: accountText("Hold to remove"))) {
                run { try await account.removePhoto() }
              }
            }
          } else {
            Button(action: save) { Text(busy ? accountText("Saving") : accountText("Save")) }
              .buttonStyle(PrimaryButton())
            PhotosPicker(selection: $item, matching: .images) { Text(accountText("Choose another")) }
              .buttonStyle(QuietButton())
          }
        }
        .frame(minHeight: 112, alignment: .top)
        .disabled(busy)
      }
      .padding(24)
      .foregroundStyle(.ink)
      .frame(maxWidth: 440, maxHeight: .infinity, alignment: .top)
      .frame(maxWidth: .infinity)
      .presentationDetents([.height(560)])
      .presentationDragIndicator(.visible)
      .presentationBackground(.page)
      .presentationCornerRadius(TupaTokens.Radius.sheet)
      .interactiveDismissDisabled(picture != nil)
      .overlay(alignment: .topTrailing) {
        Button { dismiss() } label: {
          IconLabel(String(localized: accountText("Cancel")), .close, size: 24)
            .frame(width: TupaTokens.Size.touch, height: TupaTokens.Size.touch)
        }
        .foregroundStyle(.ink).padding(12)
      }
      .task(id: item) {
        guard let item else { return }
        problem = nil
        guard let data = try? await item.loadTransferable(type: Data.self),
          let next = await Self.read(data)
        else {
          if !Task.isCancelled { problem = accountText("This photo cannot be opened. Try another.") }
          return
        }
        (picture, crop) = (next, .first(in: next.size))
      }
    }

    private func save() {
      guard let picture else { return }
      let data = Self.cut(picture, crop)
      run { try await account.setPhoto(data) }
    }

    private func run(_ action: @escaping @MainActor () async throws -> Void) {
      guard !busy else { return }
      (busy, problem) = (true, nil)
      Task {
        do {
          try await action()
          dismiss()
        } catch { problem = explain(error) }
        busy = false
      }
    }

    /// Upright, and small enough to move smoothly.
    @concurrent private static func read(_ data: Data) async -> UIImage? {
      let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: 1600,
      ]
      guard let source = CGImageSourceCreateWithData(data as CFData, nil),
        let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
      else { return nil }
      return UIImage(cgImage: image)
    }

    /// Sharp at the largest size on any screen, and about 40 KB.
    private static func cut(_ picture: UIImage, _ crop: Crop) -> Data {
      let side = 384.0
      let format = UIGraphicsImageRendererFormat()
      (format.scale, format.opaque) = (1, true)
      let part = crop.rect(in: picture.size)
      let scale = side / part.width
      return UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format)
        .jpegData(withCompressionQuality: 0.86) { context in
          // JPEG has no transparency and would show black.
          UIColor.white.setFill()
          context.fill(CGRect(x: 0, y: 0, width: side, height: side))
          picture.draw(
            in: CGRect(
              x: -part.minX * scale, y: -part.minY * scale, width: picture.size.width * scale,
              height: picture.size.height * scale))
        }
    }
  }

  /// The picture under a round window.
  private struct CropFrame: View {
    let picture: UIImage
    @Binding var crop: Crop
    let width: CGFloat
    /// Where the fingers came down.
    @State private var start: Crop?

    var body: some View {
      let part = crop.rect(in: picture.size)
      let scale = width / part.width
      let shown = CGSize(width: picture.size.width * scale, height: picture.size.height * scale)
      Color.clear
        .overlay(alignment: .topLeading) {
          Image(uiImage: picture).resizable()
            .frame(width: shown.width, height: shown.height)
            .offset(x: -part.minX * scale, y: -part.minY * scale)
        }
        .clipShape(.circle)
        .contentShape(.circle)
        .gesture(
          DragGesture(minimumDistance: 0).simultaneously(with: MagnifyGesture())
            .onChanged { value in
              let from = start ?? crop
              start = from
              var next = from
              next.zoom = from.zoom * (value.second?.magnification ?? 1)
              let way = value.first?.translation ?? .zero
              crop = next.inside(picture.size)
                .moved(right: way.width / width, down: way.height / width, in: picture.size)
            }
            .onEnded { _ in start = nil }
        )
        .accessibilityElement()
        .accessibilityLabel(Text(accountText("Your photo")))
        .accessibilityAdjustableAction { direction in
          var next = crop
          next.zoom *= direction == .increment ? 1.25 : 0.8
          crop = next.inside(picture.size)
        }
    }
  }
#endif
