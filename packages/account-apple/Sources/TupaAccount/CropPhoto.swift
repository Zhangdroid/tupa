#if os(iOS)
  import ImageIO
  import PhotosUI
  import SwiftUI
  import TupaTokens
  import TupaUI
  import UIKit.UIGestureRecognizerSubclass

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
        // The second finger often lands beside the circle.
        .contentShape(Rectangle().inset(by: -40))
        .gesture(
          Fingers { way, scale in
            var next = crop
            next.zoom *= scale
            crop = next.inside(picture.size)
              .moved(right: way.width / width, down: way.height / width, in: picture.size)
          }
        )
        .accessibilityElement()
        .accessibilityLabel(label)
        .accessibilityAdjustableAction { direction in
          var next = crop
          next.zoom *= direction == .increment ? 1.25 : 0.8
          crop = next.inside(picture.size)
        }
    }
  }

  /// One finger moves, two also make larger. `MagnifyGesture` only sees fingers that land in the same
  /// moment, which those of a person never do. This one takes the touch at once, so that the sheet
  /// around it neither scrolls nor closes.
  private struct Fingers: UIGestureRecognizerRepresentable {
    /// How far the fingers went and how much further apart they are since the last time.
    let change: (CGSize, Double) -> Void

    func makeUIGestureRecognizer(context: Context) -> Recognizer { Recognizer() }
    func handleUIGestureRecognizerAction(_ recognizer: Recognizer, context: Context) {
      let (way, scale) = recognizer.take()
      if way != .zero || scale != 1 { change(way, scale) }
    }

    final class Recognizer: UIGestureRecognizer {
      private var places: [UITouch: CGPoint] = [:]
      private var way = CGSize.zero
      private var scale = 1.0

      /// What came together since the last call. The system may report several moves at once.
      func take() -> (CGSize, Double) {
        defer { (way, scale) = (.zero, 1) }
        return (way, scale)
      }

      override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
        for touch in touches {
          if places.count < 2 { places[touch] = touch.location(in: view) } else { ignore(touch, for: event) }
        }
        state = state == .possible ? .began : .changed
      }
      override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
        let (middle, apart) = shape
        for touch in touches where places[touch] != nil { places[touch] = touch.location(in: view) }
        let (nextMiddle, nextApart) = shape
        way.width += nextMiddle.x - middle.x
        way.height += nextMiddle.y - middle.y
        if apart > 1, nextApart > 1 { scale *= nextApart / apart }
        state = .changed
      }
      override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) { lift(touches, .ended) }
      override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
        lift(touches, .cancelled)
      }
      override func reset() {
        super.reset()
        places = [:]
        _ = take()
      }
      override func canBePrevented(by other: UIGestureRecognizer) -> Bool { false }

      private func lift(_ touches: Set<UITouch>, _ end: State) {
        for touch in touches { places[touch] = nil }
        state = places.isEmpty ? end : .changed
      }
      private var shape: (CGPoint, Double) {
        let all = Array(places.values)
        guard let first = all.first, let last = all.last else { return (.zero, 0) }
        return (
          CGPoint(x: (first.x + last.x) / 2, y: (first.y + last.y) / 2),
          hypot(first.x - last.x, first.y - last.y)
        )
      }
    }
  }
#endif
