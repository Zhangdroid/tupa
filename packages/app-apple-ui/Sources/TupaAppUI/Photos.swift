#if os(iOS)
  import SwiftUI
  import TupaMessages
  import TupaRecords
  import TupaTokens
  import TupaUI
  import TupaWorld

  /// The picture behind a card and its page: a photo of a service, or one of the person's own.
  public enum Backdrop: Hashable, Identifiable, Sendable {
    case photo(WorldPhoto)
    /// A file that a record of this zone names in its `assetId`.
    case file(String, zone: String)
    /// Just chosen and not kept yet.
    case new(OwnPicture)
    public var id: String {
      switch self {
      case .photo(let photo): photo.id
      case .file(let hash, _): hash
      case .new(let picture): "new-\(picture.hashValue)"
      }
    }
  }

  /// The photos of all screens. A card and its page show the same picture, so that one can become the
  /// other.
  @MainActor @Observable public final class PhotoHost {
    struct Shown {
      let id: String
      let image: UIImage
      /// How dark the shade under words has to be.
      let strength: Double
    }
    /// Photos that could not be shown, for example without a connection.
    private var missing: Set<String> = []
    private var loaded: [Shown] = []

    public init() {}

    /// False when the screen has to show its drawing instead.
    public func canShow(_ photo: Backdrop?) -> Bool {
      photo.map { !missing.contains($0.id) } ?? false
    }
    /// Call it when the app comes back, because the connection may have too.
    public func retry() { missing = [] }

    /// A picture that is already here, for the first moment of a page.
    fileprivate func known(_ photo: Backdrop?) -> Shown? {
      photo.flatMap { photo in loaded.first { $0.id == photo.id } }
    }
    fileprivate func picture(of photo: Backdrop, _ store: RecordStore?) async -> Shown? {
      if let known = known(photo) { return known }
      guard let image = await PhotoFiles.image(photo, width: 2000, store) else {
        if !Task.isCancelled { missing.insert(photo.id) }
        return nil
      }
      let next = Shown(id: photo.id, image: image, strength: Self.strength(Self.brightness(image)))
      // Each one takes several megabytes.
      loaded = Array(([next] + loaded.filter { $0.id != photo.id }).prefix(5))
      return next
    }

    /// Enough shade for quiet text to reach a contrast of 4.5 on this picture.
    private static func strength(_ luminance: Double) -> Double {
      // The muted text of the dark scheme has a luminance of 0.57, which allows 0.088 behind it.
      func bright(_ l: Double) -> Double { l <= 0.0031308 ? l * 12.92 : 1.055 * pow(l, 1 / 2.4) - 0.055 }
      let (from, allowed, page) = (bright(luminance), bright(0.088), 0.07)
      return min(0.92, max(0.5, (from - allowed) / max(0.01, from - page)))
    }
    /// Luminance from 0 to 1, of the brightest tenth of the lower part of the picture.
    private static func brightness(_ image: UIImage) -> Double {
      let side = 24
      var pixels = [UInt8](repeating: 0, count: side * side * 4)
      guard let picture = image.cgImage,
        let context = CGContext(
          data: &pixels, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4,
          space: CGColorSpace(name: CGColorSpace.sRGB)!,
          bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
      else { return 1 }
      context.draw(picture, in: CGRect(x: 0, y: 0, width: side, height: side))
      let values = stride(from: side * (side / 4) * 4, to: pixels.count, by: 4).map { at in
        zip([0.2126, 0.7152, 0.0722], pixels[at..<at + 3]).reduce(0) { sum, part in
          let c = Double(part.1) / 255
          return sum + part.0 * (c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4))
        }
      }.sorted()
      return values[Int(Double(values.count) * 0.9)]
    }
  }

  /// Keeps pictures on the device, so that a trip looks the same without a connection.
  private enum PhotoFiles {
    private static let session: URLSession = {
      let configuration = URLSessionConfiguration.default
      configuration.urlCache = URLCache(memoryCapacity: 8 << 20, diskCapacity: 200 << 20)
      configuration.requestCachePolicy = .returnCacheDataElseLoad
      configuration.httpShouldSetCookies = false
      return URLSession(configuration: configuration)
    }()
    static func image(_ address: URL) async -> UIImage? {
      guard let (data, response) = try? await session.data(from: address),
        (response as? HTTPURLResponse)?.statusCode == 200
      else { return nil }
      return await UIImage(data: data)?.byPreparingForDisplay()
    }
    @MainActor static func image(_ picture: Backdrop, width: Int, _ store: RecordStore?) async
      -> UIImage?
    {
      let data: Data?
      switch picture {
      case .photo(let photo): return await image(photo.address(width: width))
      case .file(let hash, let zone): data = await store?.file(hash, in: zone)
      case .new(let picture): data = picture.file
      }
      guard let image = data.flatMap(UIImage.init(data:)) else { return nil }
      let part = min(1, CGFloat(width) / max(image.size.width, image.size.height))
      return await image.byPreparingThumbnail(
        ofSize: CGSize(width: image.size.width * part, height: image.size.height * part))
    }
  }

  /// How far a page is scrolled. It changes with every frame, so read it only in a modifier or in a view
  /// that holds nothing else. Whatever reads it is built again each time.
  @MainActor @Observable public final class PagePlace {
    public var top: CGFloat = 0 {
      didSet {
        let (risen, pulled) = (min(1, max(0, top / 72)), -min(0, top))
        if risen != self.risen { self.risen = risen }
        if pulled != self.pulled { self.pulled = pulled }
      }
    }
    /// How far a name has come on its way into the toolbar, from 0 to 1. It rests after that.
    public private(set) var risen: CGFloat = 0
    /// How far the page is pulled down at its top.
    public private(set) var pulled: CGFloat = 0
    /// Where the words of the page begin, as a part of the height of the screen.
    public var words: CGFloat = 0.53
    public init() {}
  }

  /// A photo that fills the page behind its content, or `cover` without one. It leans with the phone,
  /// lags behind the scroll and gets darker on the way. The shade under the words holds still.
  public struct PhotoGround<Cover: View>: View {
    let photo: Backdrop?
    let place: PagePlace
    let cover: Cover
    @Environment(PhotoHost.self) private var host
    /// `Cover` is a drawing in the dark colors of the app.
    public init(_ photo: Backdrop?, place: PagePlace, @ViewBuilder cover: () -> Cover) {
      (self.photo, self.place, self.cover) = (photo, place, cover())
    }
    public var body: some View {
      LeaningPlane(under: place) { PhotoLayers(photo: photo) { cover } }
        .modifier(LagsBehind(place: place))
        .overlay { Shade(strength: photo == nil ? 0.68 : host.known(photo)?.strength ?? 0.5, place: place) }
        .background(.page)
        .ignoresSafeArea()
        .environment(\.colorScheme, .dark)
        .allowsHitTesting(false).accessibilityHidden(true)
    }
  }

  /// The picture grows a little and stays behind while the page moves over it.
  private struct LagsBehind: ViewModifier {
    let place: PagePlace
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    func body(content: Content) -> some View {
      let top = reduceMotion ? 0 : place.top
      content
        .scaleEffect(1 + min(0.08, abs(top) / 3500), anchor: .top)
        .offset(y: -min(28, max(0, top) * 0.04))
    }
  }

  /// Keeps words readable: behind the toolbar, and from where the words of the page begin.
  private struct Shade: View {
    let strength: Double
    let place: PagePlace
    var body: some View {
      ZStack {
        LinearGradient(
          stops: [
            .init(color: .page.opacity(strength), location: 0),
            .init(color: .page.opacity(strength * 0.7), location: 0.16),
            .init(color: .page.opacity(strength * 0.24), location: max(0.2, place.words - 0.2)),
            .init(color: .page.opacity(min(0.92, strength * 1.16)), location: max(0.24, place.words)),
            .init(color: .page.opacity(strength * 0.8), location: 1),
          ], startPoint: .top, endPoint: .bottom)
        Dusk(strength: strength, place: place)
      }
    }
  }
  /// The page gets darker on the way down.
  private struct Dusk: View {
    let strength: Double
    let place: PagePlace
    var body: some View {
      Color.page.opacity(strength * 0.5 * min(1, max(0, place.top / 360)))
    }
  }

  extension View {
    /// A card on the page. Over a photo it is dark glass, so the place stays visible through it.
    public func pageCard(radius: CGFloat = TupaTokens.Radius.card) -> some View {
      modifier(PageCard(radius: radius))
    }
  }
  private struct PageCard: ViewModifier {
    let radius: CGFloat
    @Environment(\.standsOnPhoto) private var onPhoto
    func body(content: Content) -> some View {
      let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
      let card = content.frame(maxWidth: .infinity, alignment: .leading)
      if onPhoto {
        // The glass lies behind the words, not around them. Around them, SwiftUI measures and draws all
        // of the card again through the glass whenever anything in it changes, such as an emoji.
        card.environment(\.onGlass, true)
          .background { Color.clear.glassEffect(.overPhoto, in: shape) }
      } else {
        card.background {
          shape.fill(.surface).shadow(color: .shade.opacity(0.06), radius: 16, y: 8)
        }
      }
    }
  }

  /// The photo of a card. Its color stands in while it loads, and `cover` when it can't. It leans with
  /// the phone and moves a little against the scroll.
  public struct PhotoPicture<Cover: View>: View {
    let photo: Backdrop?
    let cover: Cover
    public init(_ photo: Backdrop?, @ViewBuilder cover: () -> Cover) {
      (self.photo, self.cover) = (photo, cover())
    }
    public var body: some View {
      LeaningPlane { PhotoLayers(photo: photo) { cover } }.accessibilityHidden(true)
    }
  }

  private struct PhotoLayers<Cover: View>: View {
    let photo: Backdrop?
    @ViewBuilder let cover: () -> Cover
    @Environment(PhotoHost.self) private var host
    @Environment(RecordStore.self) private var store: RecordStore?
    @State private var shown: PhotoHost.Shown?
    var body: some View {
      // A page starts with the picture that its card has loaded.
      let known = host.known(photo) ?? shown
      Color.stone
        .overlay {
          if !host.canShow(photo) { cover().transition(.opacity) }
          if let known, known.id == photo?.id {
            Image(uiImage: known.image).resizable().scaledToFill().id(known.id).transition(.opacity)
          }
        }
        .clipped()
        .animation(.easeInOut(duration: 0.35), value: known?.id)
        .animation(.easeInOut(duration: 0.35), value: host.canShow(photo))
        .task(id: photo?.id) {
          guard let photo, host.canShow(photo), host.known(photo) == nil else { return }
          let picture = await host.picture(of: photo, store)
          if !Task.isCancelled { shown = picture }
        }
    }
  }

  /// A picture from an address. Nothing shows until it is there.
  public struct WebPicture: View {
    let address: URL
    @State private var image: UIImage?
    public init(_ address: URL) { self.address = address }
    public var body: some View {
      Color.clear
        .overlay {
          if let image { Image(uiImage: image).resizable().scaledToFill().transition(.opacity) }
        }
        .clipped()
        .animation(.easeOut(duration: 0.3), value: image)
        .task(id: address) { image = await PhotoFiles.image(address) }
        .accessibilityHidden(true)
    }
  }

  /// Thanks the photographer. Show it at the end of the page that the photo belongs to.
  public struct PhotoCredit: View {
    let photo: WorldPhoto
    let t: Messages
    public init(_ photo: WorldPhoto, _ t: Messages) { (self.photo, self.t) = (photo, t) }
    public var body: some View {
      Text(line).font(tupaFont(13, relativeTo: .caption)).foregroundStyle(.muted).tint(.muted)
    }
    private var line: AttributedString {
      t.pieces("photo.credit", ["author": photo.author, "source": photo.source])
        .reduce(into: AttributedString()) { line, piece in
          switch piece {
          case .text(let text): line += AttributedString(text)
          case .tag(let name, let text):
            var part = AttributedString(text)
            part.link = name == "person" ? photo.authorUrl : photo.sourceUrl
            part.underlineStyle = .single
            line += part
          }
        }
    }
  }

  /// A small picture of a photo, on its own color until it is there.
  public struct PhotoThumb: View {
    let photo: Backdrop
    let side: CGFloat
    public init(_ photo: Backdrop, side: CGFloat) { (self.photo, self.side) = (photo, side) }
    @Environment(RecordStore.self) private var store: RecordStore?
    @State private var image: UIImage?
    public var body: some View {
      Color.field
        .overlay {
          if let image { Image(uiImage: image).resizable().scaledToFill().transition(.opacity) }
        }
        .frame(width: side, height: side)
        .clipShape(.rect(cornerRadius: side * 0.28, style: .continuous))
        .animation(.easeOut(duration: 0.25), value: image)
        .task(id: photo.id) { image = await PhotoFiles.image(photo, width: Int(side * 4), store) }
        .accessibilityHidden(true)
    }
  }

  /// Photos to choose from in one row, and the drawing for no photo. Put it in a form.
  public struct PhotoChoice: View {
    let photos: [WorldPhoto]
    @Binding var choice: WorldPhoto?
    let t: Messages
    public init(_ photos: [WorldPhoto], choice: Binding<WorldPhoto?>, _ t: Messages) {
      (self.photos, _choice, self.t) = (photos, choice, t)
    }
    public var body: some View {
      VStack(alignment: .leading, spacing: 10) {
        ScrollView(.horizontal) {
          HStack(spacing: 10) {
            ForEach(Array(photos.enumerated()), id: \.element.id) { index, photo in
              option(photo.alt ?? t("photo.number", ["number": index + 1]), photo) {
                PhotoThumb(.photo(photo), side: 84)
              }
            }
            option(t("photo.drawing"), nil) {
              Text(t("photo.drawing")).font(tupaFont(14, .semibold, relativeTo: .footnote))
                .frame(width: 84, height: 84)
                .background(.field, in: .rect(cornerRadius: 24, style: .continuous))
            }
          }
          .padding(3)
        }
        .scrollIndicators(.hidden)
        if let choice { PhotoCredit(choice, t).padding(.leading, 20) }
      }
      .sensoryFeedback(.selection, trigger: choice)
    }
    private func option(_ label: String, _ photo: WorldPhoto?, @ViewBuilder _ picture: () -> some View)
      -> some View
    {
      let on = choice?.id == photo?.id
      return Button { choice = photo } label: {
        picture()
          .overlay(alignment: .bottomTrailing) {
            if on {
              TupaIconView(.check).frame(width: 14).foregroundStyle(.onInk)
                .frame(width: 24, height: 24).background(.ink, in: .circle).padding(6)
            }
          }
          .overlay {
            RoundedRectangle(cornerRadius: 26, style: .continuous)
              .strokeBorder(.ink, lineWidth: on ? 2 : 0).padding(-3)
          }
      }
      .buttonStyle(.plain)
      .accessibilityLabel(label).accessibilityAddTraits(on ? .isSelected : [])
    }
  }
#endif
