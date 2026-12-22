#if os(iOS)
  import SwiftUI
  import TupaMessages
  import TupaTokens
  import TupaUI
  import TupaWorld

  /// Shares one photo behind all screens, as `SceneHost` does for the grain picture. The latest
  /// screen that wants one gets it.
  @MainActor @Observable public final class PhotoHost {
    struct Shown {
      let id: String
      let image: UIImage
      let strength: Double
    }
    private var claims: [(id: UUID, photo: WorldPhoto)] = []
    /// Photos that could not be shown, for example without a connection.
    private var missing: Set<String> = []
    private(set) var shown: Shown?
    /// Where the first words on the photo begin before the page scrolls.
    fileprivate(set) var words: CGFloat = 400
    /// How far the page over the photo is scrolled.
    public var scrolled: CGFloat = 0
    @ObservationIgnored private var loaded: [Shown] = []
    /// The card a page grows out of, and shrinks back into.
    struct Origin: Equatable {
      let photo: String
      let frame: CGRect
      let radius: CGFloat
    }
    private(set) var origin: Origin?

    public init() {}

    /// Call it before the page of this photo opens. `frame` is that of the card on the screen.
    public func grow(_ photo: WorldPhoto?, from frame: CGRect, radius: CGFloat) {
      origin = photo.map { Origin(photo: $0.id, frame: frame, radius: radius) }
    }
    var wanted: WorldPhoto? { claims.last.map(\.photo).flatMap { missing.contains($0.id) ? nil : $0 } }
    /// Nothing else may stand behind the page then.
    public var isCovered: Bool { wanted != nil }
    /// False when the screen has to show its grain picture instead.
    public func canShow(_ photo: WorldPhoto?) -> Bool {
      photo.map { !missing.contains($0.id) } ?? false
    }
    /// Call it when the app comes back, because the connection may have too.
    public func retry() { missing = [] }

    fileprivate func claim(_ photo: WorldPhoto?, of id: UUID) {
      guard let photo else { return claims.removeAll { $0.id == id } }
      if let index = claims.firstIndex(where: { $0.id == id }) {
        if claims[index].photo != photo { claims[index].photo = photo }
      } else {
        claims.append((id, photo))
      }
      // A card has often loaded it already. Then the page starts with it.
      if let photo = wanted, let known = loaded.first(where: { $0.id == photo.id }) { shown = known }
    }

    fileprivate func load() async {
      guard let photo = wanted, shown?.id != photo.id else { return }
      guard let next = await picture(of: photo) else {
        if !Task.isCancelled { missing.insert(photo.id) }
        return
      }
      if !Task.isCancelled { shown = next }
    }
    /// The same picture for a card and for its page, so that one can become the other.
    fileprivate func picture(of photo: WorldPhoto) async -> Shown? {
      if let known = loaded.first(where: { $0.id == photo.id }) { return known }
      guard let image = await PhotoFiles.image(photo.address(width: 2000)) else { return nil }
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
  }

  /// The photo behind all screens, with a shade under the words that lie on it.
  public struct PhotoBackdrop: View {
    @Environment(PhotoHost.self) private var host
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    public init() {}
    public var body: some View {
      GeometryReader { area in
        // Another photo waits for its picture and then fades over the one before.
        let open = host.isCovered && host.shown != nil
        ZStack {
          if let shown = host.shown {
            let origin = host.origin.flatMap { $0.photo == shown.id && !reduceMotion ? $0 : nil }
            Unfolding(
              open: open, origin: origin, size: area.size,
              picture: Image(uiImage: shown.image).resizable(),
              shade: shade(area.size.height, shown.strength)
            )
            .id(shown.id)
            .transition(
              .asymmetric(insertion: origin == nil ? .opacity : .identity, removal: .opacity))
          }
        }
        .animation(.easeInOut(duration: 0.5), value: host.shown?.id)
        .task(id: host.wanted?.id) { await host.load() }
      }
      .ignoresSafeArea()
      .environment(\.colorScheme, .dark)
      .allowsHitTesting(false).accessibilityHidden(true)
    }

    private func shade(_ height: CGFloat, _ strength: Double) -> some View {
      let from = min(0.98, max(0.02, (host.words - 12) / max(1, height)))
      return ZStack(alignment: .top) {
        LinearGradient(
          stops: [
            .init(color: .page.opacity(0), location: max(0, from - 0.16)),
            .init(color: .page.opacity(strength), location: from),
            .init(color: .page.opacity(max(strength, 0.8)), location: 1),
          ], startPoint: .top, endPoint: .bottom)
        LinearGradient(
          colors: [.page.opacity(0.7), .page.opacity(0)], startPoint: .top, endPoint: .bottom
        )
        .frame(height: 130)
        Dusk(height: height, strength: strength)
      }
    }
  }

  /// The shade holds still like the photo. In its place the whole photo gets darker while the page
  /// scrolls, soon enough for the words that leave the shade. Only this view follows the scroll.
  private struct Dusk: View {
    let height: CGFloat
    let strength: Double
    @Environment(PhotoHost.self) private var host
    var body: some View {
      Color.page.opacity(strength * min(1, max(0, host.scrolled / max(1, height * 0.16))))
        .animation(.easeOut(duration: 0.12), value: host.scrolled)
    }
  }

  /// Starts a new photo in its card. It would be there in full size at once if the page itself
  /// decided how far it is.
  private struct Unfolding<Shade: View>: View {
    let open: Bool
    let origin: PhotoHost.Origin?
    let size: CGSize
    let picture: Image
    let shade: Shade
    @State private var grown: Bool
    init(open: Bool, origin: PhotoHost.Origin?, size: CGSize, picture: Image, shade: Shade) {
      (self.open, self.origin, self.size) = (open, origin, size)
      (self.picture, self.shade) = (picture, shade)
      _grown = State(initialValue: open && origin == nil)
    }
    var body: some View {
      Growing(progress: grown ? 1 : 0, origin: origin, size: size, picture: picture, shade: shade)
        .onChange(of: open, initial: true) {
          if grown == open { return }
          withAnimation(origin == nil ? .easeInOut(duration: 0.35) : TupaTokens.Motion.trail) {
            grown = open
          }
        }
    }
  }

  /// A photo on its way between a card and the whole screen. Without a card it fades.
  private struct Growing<Shade: View>: View, Animatable {
    var progress: Double
    let origin: PhotoHost.Origin?
    let size: CGSize
    let picture: Image
    let shade: Shade
    nonisolated var animatableData: Double {
      get { progress }
      set { progress = newValue }
    }
    var body: some View {
      let whole = CGRect(origin: .zero, size: size)
      let from = origin?.frame ?? whole
      func mix(_ a: CGFloat, _ b: CGFloat) -> CGFloat { a + (b - a) * progress }
      let rect = CGRect(
        x: mix(from.minX, 0), y: mix(from.minY, 0), width: max(1, mix(from.width, size.width)),
        height: max(1, mix(from.height, size.height)))
      // The corners of the screen itself take over at the end.
      let radius = origin.map { max(0, $0.radius * (1 - progress)) } ?? 0
      return ZStack {
        picture.scaledToFill().frame(width: rect.width, height: rect.height)
        shade.frame(width: size.width, height: size.height)
          .offset(x: size.width / 2 - rect.midX, y: size.height / 2 - rect.midY)
          .opacity(min(1, max(0, progress)))
      }
      .frame(width: rect.width, height: rect.height)
      .clipShape(.rect(cornerRadius: radius, style: .continuous))
      .position(x: rect.midX, y: rect.midY)
      .opacity(origin == nil ? progress : progress > 0.001 ? 1 : 0)
    }
  }

  extension View {
    /// Puts a photo behind this screen for as long as it is there.
    public func photoPage(_ photo: WorldPhoto?) -> some View { modifier(PhotoPage(photo: photo)) }
    /// The words that lie on the photo. They are light in both schemes, and the shade begins where
    /// they do. `page` names the coordinate space of what scrolls, whose top is `top` points below
    /// the edge of the screen at first.
    public func onPhoto(_ on: Bool, page: String, top: CGFloat) -> some View {
      modifier(OnPhoto(on: on, page: page, top: top))
    }
    /// A card on the page. Behind it lies the plain page or a photo.
    public func pageCard(radius: CGFloat = TupaTokens.Radius.card) -> some View {
      modifier(PageCard(radius: radius))
    }
  }
  private struct PhotoPage: ViewModifier {
    let photo: WorldPhoto?
    @Environment(PhotoHost.self) private var host
    @State private var id = UUID()
    func body(content: Content) -> some View {
      content
        .onChange(of: photo, initial: true) { host.claim(photo, of: id) }
        .onDisappear { host.claim(nil, of: id) }
    }
  }
  private struct OnPhoto: ViewModifier {
    let on: Bool
    let page: String
    let top: CGFloat
    @Environment(PhotoHost.self) private var host
    @Environment(\.colorScheme) private var scheme
    func body(content: Content) -> some View {
      content
        .environment(\.colorScheme, on ? .dark : scheme)
        .onGeometryChange(for: CGFloat.self) { [page, top] in
          ($0.frame(in: .named(page)).minY + top).rounded()
        } action: {
          if on { host.words = $0 }
        }
    }
  }
  private struct PageCard: ViewModifier {
    let radius: CGFloat
    @Environment(\.standsOnPhoto) private var onPhoto
    func body(content: Content) -> some View {
      let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
      content.frame(maxWidth: .infinity, alignment: .leading)
        .background {
          // Close to solid over a photo, so that small text stays easy to read.
          shape.fill(.surface).background(.page.opacity(onPhoto ? 0.8 : 0), in: shape)
            .shadow(color: .shade.opacity(onPhoto ? 0 : 0.06), radius: 16, y: 8)
        }
    }
  }

  /// The photo of a card. Its color stands in while it loads, and `cover` when it can't.
  public struct PhotoPicture<Cover: View>: View {
    let photo: WorldPhoto?
    let cover: Cover
    @Environment(PhotoHost.self) private var host
    @State private var image: UIImage?
    @State private var failed = false
    public init(_ photo: WorldPhoto?, @ViewBuilder cover: () -> Cover) {
      (self.photo, self.cover) = (photo, cover())
    }
    public var body: some View {
      Color.stone
        .overlay {
          if photo == nil || failed { cover }
          if let image { Image(uiImage: image).resizable().scaledToFill().transition(.opacity) }
        }
        .clipped()
        .animation(.easeOut(duration: 0.25), value: image)
        .task(id: photo?.id) {
          guard let photo else { return image = nil }
          let picture = await host.picture(of: photo)
          if Task.isCancelled { return }
          (image, failed) = (picture?.image, picture == nil)
        }
        .accessibilityHidden(true)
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

  /// Thanks everyone whose photo is on the page.
  public struct PhotoCredits: View {
    let photos: [WorldPhoto]
    let t: Messages
    public init(_ photos: [WorldPhoto], _ t: Messages) { (self.photos, self.t) = (photos, t) }
    public var body: some View {
      Text(line).font(tupaFont(13, relativeTo: .caption)).foregroundStyle(.muted).tint(.muted)
    }
    private var line: AttributedString {
      var known: Set<URL> = []
      let authors = photos.filter { known.insert($0.authorUrl).inserted }
      return t.pieces("photo.credits").reduce(into: AttributedString()) { line, piece in
        guard case .tag = piece else {
          if case .text(let text) = piece { line += AttributedString(text) }
          return
        }
        for (index, photo) in authors.enumerated() {
          var name = AttributedString(photo.author)
          name.link = photo.authorUrl
          name.underlineStyle = .single
          line += AttributedString(index > 0 ? ", " : "") + name
        }
      }
    }
  }

  /// Thanks the photographer. Show it on every page with a photo.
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
    let photo: WorldPhoto
    let side: CGFloat
    public init(_ photo: WorldPhoto, side: CGFloat) { (self.photo, self.side) = (photo, side) }
    @State private var image: UIImage?
    public var body: some View {
      Color.field
        .overlay {
          if let image { Image(uiImage: image).resizable().scaledToFill().transition(.opacity) }
        }
        .frame(width: side, height: side)
        .clipShape(.rect(cornerRadius: side * 0.28, style: .continuous))
        .animation(.easeOut(duration: 0.25), value: image)
        .task(id: photo.id) { image = await PhotoFiles.image(photo.address(width: Int(side * 4))) }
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
                PhotoThumb(photo, side: 84)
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
