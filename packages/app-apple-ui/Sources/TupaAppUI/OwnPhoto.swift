#if os(iOS)
  import PhotosUI
  import SwiftUI
  import TupaRecords

  /// Opens the photo library and gives back a picture that is fit to keep. It needs no permission,
  /// because the app only gets the photo that was chosen.
  public struct OwnPhotoButton<Label: View>: View {
    let choose: (OwnPicture?) -> Void
    let label: Label
    @State private var item: PhotosPickerItem?
    @State private var busy = false

    /// `choose` gets nil when the picture can't be read. For a face, show it in `CropSheet` next.
    public init(choose: @escaping (OwnPicture?) -> Void, @ViewBuilder label: () -> Label) {
      (self.choose, self.label) = (choose, label())
    }

    public var body: some View {
      PhotosPicker(selection: $item, matching: .images) {
        label.opacity(busy ? 0.4 : 1).overlay { if busy { ProgressView() } }
      }
      .disabled(busy)
      .animation(.easeOut(duration: 0.2), value: busy)
      .task(id: item) {
        guard let item else { return }
        busy = true
        let data = try? await item.loadTransferable(type: Data.self)
        let picture = await Self.prepare(data)
        (busy, self.item) = (false, nil)
        choose(picture)
      }
    }
    /// A large photo takes a moment, so the screen goes on meanwhile.
    @concurrent private static func prepare(_ data: Data?) async -> OwnPicture? {
      data.flatMap { OwnPicture($0) }
    }
  }
#endif
