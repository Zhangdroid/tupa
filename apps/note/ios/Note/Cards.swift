import NoteCore
import SwiftUI
import TupaAppUI
import TupaRecords
import TupaTime
import TupaTokens
import TupaUI

/// A record that has a line of the note for itself. It shows how the record is now.
struct CardView: View {
  let ref: Ref
  let name: String
  let desk: Desk
  let takeOut: () -> Void
  @Environment(Shelf.self) private var shelf
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    let thing = shelf.library.things[ref.id]
    Button { desk.open(ref) } label: {
      if let thing {
        if let trip = thing.trip {
          TripCard(thing: thing, trip: trip)
        } else if thing.picture != nil {
          PhotoCard(thing: thing)
        } else {
          PlainCard(thing: thing, note: shelf.note(thing.id))
        }
      } else {
        gone
      }
    }
    .buttonStyle(CardButton())
    .disabled(!shelf.canOpen(ref))
    .overlay(alignment: .topTrailing) {
      if desk.place.isWriting {
        Button {
          takeOut()
          let key = thing?.kind == .photo ? "note.photoOut" : "note.out"
          shelf.toasts.show(t(key), undoLabel: t("common.undo")) { desk.paper.undoLast() }
        } label: {
          TupaIconView(.close).frame(width: 18, height: 18).frame(width: 34, height: 34)
            .background(.page.opacity(0.82), in: .circle).frame(width: 48, height: 48)
            .contentShape(.rect)
        }
        .buttonStyle(PressButton()).padding(4).transition(.opacity)
        .accessibilityLabel(t("note.takeOut", ["name": said(thing)]))
      }
    }
    .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: desk.place.isWriting)
  }

  /// Most photos have no name.
  private func said(_ thing: Thing?) -> String {
    thing.map(words.name) ?? (name.isEmpty ? words.kind(ThingKind(type: ref.type)) : name)
  }
  private var gone: some View {
    HStack(spacing: 14) {
      TupaIconView(ThingKind(type: ref.type).icon).frame(width: 24, height: 24)
      VStack(alignment: .leading, spacing: 2) {
        Text(name.isEmpty ? t("note.gone") : name).fontWeight(.semibold)
        if !name.isEmpty { Text(t("note.gone")).font(tupaFont(14, relativeTo: .footnote)) }
      }
      Spacer(minLength: 44)
    }
    .foregroundStyle(.muted).padding(18)
    .overlay { RoundedRectangle(cornerRadius: 24, style: .continuous).stroke(.line, lineWidth: 1.5) }
  }
}

private struct TripCard: View {
  let thing: Thing
  let trip: Trip
  var body: some View {
    let facts =
      [words.phase(trip), trip.from.isEmpty ? nil : words.range(trip.from, trip.to)]
      .compactMap(\.self) + trip.places.filter { !trip.title.contains($0) }
    VStack(alignment: .leading, spacing: 0) {
      TripPicture(trip: trip).frame(height: 168)
      VStack(alignment: .leading, spacing: 4) {
        Text(words.name(thing)).font(tupaFont(20, .bold, relativeTo: .title3)).tracking(-0.3)
        Text(facts.joined(separator: " · ")).font(tupaFont(15, relativeTo: .subheadline))
          .foregroundStyle(.muted)
      }
      .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
      .padding(.horizontal, 20).padding(.top, 14).padding(.bottom, 18)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .paper()
  }
}

struct TripPicture: View {
  let trip: Trip
  var body: some View {
    PhotoPicture(trip.picture) { SceneCover(trip.scene.isEmpty ? "arch" : trip.scene, .wide) }
  }
}

private struct PhotoCard: View {
  let thing: Thing
  var body: some View {
    let facts = words.facts(thing)
    VStack(alignment: .leading, spacing: 8) {
      // A tall one does not fill more than the screen.
      PhotoPicture(thing.picture) { TupaIconView(.photo).frame(width: 40, height: 40) }
        .aspectRatio(min(3, max(0.8, thing.ratio ?? 1.5)), contentMode: .fit)
        .clipShape(.rect(cornerRadius: 26, style: .continuous))
      if !thing.title.isEmpty || !facts.isEmpty {
        let gap = thing.title.isEmpty || facts.isEmpty ? "" : "  "
        Text(
          "\(Text(thing.title).fontWeight(.semibold).foregroundStyle(.ink))\(gap + facts.joined(separator: " · "))"
        )
          .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
          .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(([words.name(thing)] + facts).joined(separator: ", "))
  }
}

private struct PlainCard: View {
  let thing: Thing
  let note: Note?
  var body: some View {
    let text = note.flatMap { $0.named ? firstWords(plain($0.content), longest: 160) : nil } ?? ""
    let detail =
      text.isEmpty
      ? ([words.kind(thing.kind)] + words.facts(thing)).joined(separator: " · ") : text
    HStack(spacing: 14) {
      TupaIconView(thing.kind.icon).frame(width: 26, height: 26).frame(width: 48, height: 48)
        .background(.recess, in: .rect(cornerRadius: 16, style: .continuous))
      VStack(alignment: .leading, spacing: 2) {
        Text(words.name(thing)).fontWeight(.semibold)
        Text(detail).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted).lineLimit(3)
      }
      .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
      Spacer(minLength: 34)
    }
    .padding(14)
    .frame(maxWidth: .infinity, alignment: .leading)
    .paper()
  }
}

/// One record in a list to choose from.
struct ThingRow: View {
  let thing: Thing
  var side: CGFloat = 48
  var body: some View {
    let detail = ([words.kind(thing.kind)] + words.facts(thing)).joined(separator: " · ")
    HStack(spacing: 14) {
      if let picture = thing.picture {
        PhotoThumb(picture, side: side)
      } else {
        TupaIconView(thing.kind.icon).frame(width: side * 0.54, height: side * 0.54)
          .frame(width: side, height: side)
          .background(.recess, in: .rect(cornerRadius: side * 0.3, style: .continuous))
      }
      VStack(alignment: .leading, spacing: 1) {
        Text(words.name(thing)).font(tupaFont(17, .semibold)).lineLimit(1)
        Text(detail).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted).lineLimit(1)
      }
      Spacer(minLength: 0)
    }
    .padding(.horizontal, 8).padding(.vertical, 6).frame(minHeight: 48).contentShape(.rect)
  }
}

extension View {
  /// A sheet of paper on the page.
  func paper(radius: CGFloat = 26) -> some View {
    background { RoundedRectangle(cornerRadius: radius, style: .continuous).fill(.surface) }
      .clipShape(.rect(cornerRadius: radius, style: .continuous))
      .background {
        RoundedRectangle(cornerRadius: radius, style: .continuous).fill(.surface)
          .shadow(color: .shade.opacity(0.1), radius: 11, y: 6)
      }
  }
}

/// One of the person's photos, as large as the screen. Two fingers bring it closer.
struct PhotoPage: View {
  let thing: Thing
  @Environment(RecordStore.self) private var store
  @Environment(\.dismiss) private var dismiss
  @State private var image: UIImage?
  @State private var isMissing = false
  var body: some View {
    NavigationStack {
      ZStack {
        Color.page.ignoresSafeArea()
        if let image {
          Zoom(image: image).ignoresSafeArea().accessibilityLabel(words.name(thing))
            .accessibilityAddTraits(.isImage)
        } else if isMissing {
          EmptyNote(t("photo.unreadable")).padding(20)
        } else {
          ProgressView()
        }
      }
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button { dismiss() } label: { IconLabel(t("common.close"), .close, size: 26) }
        }
      }
    }
    .tint(.ink)
    .task {
      let data = await store.file(thing.file ?? "", in: thing.ref.zoneId)
      image = data.flatMap(UIImage.init(data:))
      isMissing = image == nil
    }
  }

  private struct Zoom: UIViewRepresentable {
    let image: UIImage
    func makeUIView(context: Context) -> Pane { Pane(image) }
    func updateUIView(_ pane: Pane, context: Context) {}
  }
  private final class Pane: UIScrollView, UIScrollViewDelegate {
    private let picture: UIImageView
    init(_ image: UIImage) {
      picture = UIImageView(image: image)
      super.init(frame: .zero)
      delegate = self
      (minimumZoomScale, maximumZoomScale) = (1, 5)
      (showsVerticalScrollIndicator, showsHorizontalScrollIndicator) = (false, false)
      contentInsetAdjustmentBehavior = .never
      picture.contentMode = .scaleAspectFit
      addSubview(picture)
      let twice = UITapGestureRecognizer(target: self, action: #selector(tapped))
      twice.numberOfTapsRequired = 2
      addGestureRecognizer(twice)
    }
    required init?(coder: NSCoder) { fatalError() }
    @objc private func tapped(_ tap: UITapGestureRecognizer) {
      if zoomScale > 1 { return setZoomScale(1, animated: true) }
      let point = tap.location(in: picture)
      let size = CGSize(width: bounds.width / 2.5, height: bounds.height / 2.5)
      zoom(
        to: CGRect(
          x: point.x - size.width / 2, y: point.y - size.height / 2, width: size.width,
          height: size.height), animated: true)
    }
    override func layoutSubviews() {
      super.layoutSubviews()
      if zoomScale == 1 {
        picture.frame = bounds
        contentSize = bounds.size
      }
    }
    func viewForZooming(in scrollView: UIScrollView) -> UIView? { picture }
  }
}
