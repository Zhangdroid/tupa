#if os(iOS)
  import ImageIO
  import PhotosUI
  import SwiftUI
  import TupaTokens
  import TupaUI

  /// Cuts a round face out of a photo, on a sheet of its own. For people other than the one who is
  /// signed in, who has `PersonSheet`.
  public struct CropSheet: View {
    let title: String
    let save: (Data) -> Void
    @State private var picture: UIImage
    @State private var crop: Crop
    @State private var item: PhotosPickerItem?
    @State private var problem: LocalizedStringResource?
    @Environment(\.dismiss) private var dismiss

    /// `save` gets a square JPEG. Nil when the photo can't be read.
    public init?(_ title: String, photo: Data, save: @escaping (Data) -> Void) {
      guard let picture = UIImage(data: photo) else { return nil }
      (self.title, self.save) = (title, save)
      _picture = State(initialValue: picture)
      _crop = State(initialValue: .first(in: picture.size))
    }

    public var body: some View {
      GlassSheet(title, close: String(localized: accountText("Cancel"))) {
        ScrollView {
          VStack(spacing: 18) {
            CropPhoto(
              picture: picture, crop: $crop, item: $item, label: Text(title), busy: false,
              save: {
                save(PhotoCut.cut(picture, crop))
                dismiss()
              })
            if let problem {
              Text(problem).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.danger)
                .multilineTextAlignment(.center)
            }
          }
          .padding(20).frame(maxWidth: 440).frame(maxWidth: .infinity)
        }
        .scrollBounceBehavior(.basedOnSize)
      }
      .presentationDetents([.large])
      .interactiveDismissDisabled()
      .task(id: item) {
        guard let item else { return }
        problem = nil
        let data = try? await item.loadTransferable(type: Data.self)
        let next = if let data { await PhotoCut.read(data) } else { UIImage?.none }
        guard !Task.isCancelled else { return }
        if let next {
          (picture, crop) = (next, .first(in: next.size))
        } else {
          problem = accountText("This photo cannot be opened. Try another.")
        }
        self.item = nil
      }
    }
  }

  /// The photo under a round window, with what can be done about it.
  struct CropPhoto: View {
    let picture: UIImage
    @Binding var crop: Crop
    @Binding var item: PhotosPickerItem?
    let label: Text
    let busy: Bool
    let save: () -> Void

    var body: some View {
      VStack(spacing: 18) {
        CropFrame(picture: picture, crop: $crop, label: label)
        Text(accountText("Drag and pinch until it fits."))
          .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
        VStack(spacing: 8) {
          Button(action: save) { Text(busy ? accountText("Saving") : accountText("Save")) }
            .buttonStyle(PrimaryButton())
          PhotosPicker(selection: $item, matching: .images) { Text(accountText("Choose another")) }
            .buttonStyle(QuietButton())
        }
      }
      .multilineTextAlignment(.center)
    }
  }

  enum PhotoCut {
    /// Upright, and small enough to move smoothly.
    @concurrent static func read(_ data: Data) async -> UIImage? {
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
    static func cut(_ picture: UIImage, _ crop: Crop) -> Data {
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
    let label: Text
    private let width: CGFloat = 240
    /// Where the fingers came down.
    @State private var start: Crop?
    /// This also ends when the system takes the touch away, which `onEnded` does not hear of.
    @GestureState private var touched = false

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
        .frame(width: width, height: width)
        .clipShape(.circle)
        .contentShape(.circle)
        // The sheet would scroll or close instead.
        .highPriorityGesture(
          DragGesture(minimumDistance: 0).simultaneously(with: MagnifyGesture())
            .updating($touched) { _, touched, _ in touched = true }
            .onChanged { value in
              let from = start ?? crop
              start = from
              var next = from
              next.zoom = from.zoom * (value.second?.magnification ?? 1)
              let way = value.first?.translation ?? .zero
              crop = next.inside(picture.size)
                .moved(right: way.width / width, down: way.height / width, in: picture.size)
            }
        )
        .onChange(of: touched) { if !touched { start = nil } }
        .accessibilityElement()
        .accessibilityLabel(label)
        .accessibilityAdjustableAction { direction in
          var next = crop
          next.zoom *= direction == .increment ? 1.25 : 0.8
          crop = next.inside(picture.size)
        }
    }
  }
#endif
