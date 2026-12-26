#if os(iOS)
  import SwiftUI
  import TupaMessages
  import TupaRecords
  import TupaTokens
  import TupaUI

  /// Someone touches what matters in their photo, and sees at once what each screen shows of it.
  public struct MiddleSheet: View {
    let picture: OwnPicture
    let labels: FormLabels
    let t: Messages
    let save: (OwnPicture) -> Void
    @State private var point = CGPoint(x: 0.5, y: 0.5)
    private let image: UIImage

    /// `picture` is the whole one, also when a part of it was kept before.
    public init?(
      _ picture: OwnPicture, labels: FormLabels, _ t: Messages,
      save: @escaping (OwnPicture) -> Void
    ) {
      guard let image = UIImage(data: picture.file) else { return nil }
      (self.picture, self.labels, self.t, self.save) = (picture, labels, t, save)
      self.image = image
    }

    private var part: PicturePart { PicturePart(around: point.x, point.y) }

    public var body: some View {
      FormSheet(
        t("photo.adjust"), labels: labels,
        save: {
          guard let next = OwnPicture(picture.file, part: part) else {
            return t("photo.unreadable")
          }
          save(next)
          return nil
        }
      ) {
        Section {
          VStack(spacing: 18) {
            Text(t("photo.middle")).foregroundStyle(.muted).multilineTextAlignment(.center)
            whole
            HStack(alignment: .bottom, spacing: 24) {
              window("photo.wide", CGSize(width: 187, height: 110))
              window("photo.tall", CGSize(width: 55, height: 110))
            }
          }
          .frame(maxWidth: .infinity)
        }
        .listRowBackground(Color.clear)
        .listRowInsets(.init())
      }
    }

    private var whole: some View {
      Image(uiImage: image).resizable().scaledToFit()
        .overlay {
          GeometryReader { place in
            Color.clear.contentShape(.rect)
              // It takes the touch at once, so that the sheet does not scroll away under it.
              .highPriorityGesture(
                DragGesture(minimumDistance: 0).onChanged { touch in
                  point = CGPoint(
                    x: min(1, max(0, touch.location.x / place.size.width)),
                    y: min(1, max(0, touch.location.y / place.size.height)))
                })
            Circle().strokeBorder(.white, lineWidth: 3).frame(width: 44, height: 44)
              .shadow(color: .black.opacity(0.6), radius: 2)
              .position(
                x: part.rect.midX * place.size.width, y: part.rect.midY * place.size.height
              )
              .allowsHitTesting(false)
          }
        }
        .clipShape(.rect(cornerRadius: 20, style: .continuous))
        .frame(maxHeight: 340)
        .accessibilityElement()
        .accessibilityLabel(t("photo.point"))
        .accessibilityAdjustableAction { direction in
          let step = direction == .increment ? 0.1 : -0.1
          // Up and down for a tall picture, sideways for a wide one.
          if picture.height > picture.width {
            point.y = min(1, max(0, point.y + step))
          } else {
            point.x = min(1, max(0, point.x + step))
          }
        }
    }

    private func window(_ name: String, _ size: CGSize) -> some View {
      let place = part.place(
        of: CGSize(width: picture.width, height: picture.height), in: size)
      return VStack(spacing: 8) {
        Color.clear.frame(width: size.width, height: size.height)
          .overlay(alignment: .topLeading) {
            Image(uiImage: image).resizable()
              .frame(width: place.width, height: place.height)
              .offset(x: place.minX, y: place.minY)
          }
          .clipShape(.rect(cornerRadius: 12, style: .continuous))
        Text(t(name)).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
      }
      .accessibilityElement(children: .combine)
    }
  }
#endif
