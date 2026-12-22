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
    /// Where the first words on the photo begin.
    fileprivate(set) var words: CGFloat = 400
    @ObservationIgnored private var loaded: [Shown] = []

    public init() {}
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
    }

    fileprivate func load(width: CGFloat) async {
      guard let photo = wanted, shown?.id != photo.id else { return }
      if let known = loaded.first(where: { $0.id == photo.id }) { return shown = known }
      guard let image = await PhotoFiles.image(photo.address(width: Int(width))) else {
        if !Task.isCancelled { missing.insert(photo.id) }
        return
      }
      let next = Shown(id: photo.id, image: image, strength: Self.strength(Self.brightness(image)))
      // Each one takes several megabytes.
      loaded = Array(([next] + loaded).prefix(4))
      if !Task.isCancelled { shown = next }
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
    public init() {}
    public var body: some View {
      GeometryReader { area in
        ZStack {
          if let shown = host.shown, host.isCovered {
            Image(uiImage: shown.image).resizable().scaledToFill()
              .frame(width: area.size.width, height: area.size.height).clipped()
              .id(shown.id).transition(.opacity)
            shade(area.size.height, shown.strength).transition(.opacity)
          }
        }
        .animation(.easeInOut(duration: 0.5), value: host.shown?.id)
        .animation(.easeInOut(duration: 0.35), value: host.isCovered)
        .task(id: host.wanted?.id) { await host.load(width: 2400) }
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
      }
    }
  }

  extension View {
    /// Puts a photo behind this screen for as long as it is there.
    public func photoPage(_ photo: WorldPhoto?) -> some View { modifier(PhotoPage(photo: photo)) }
    /// The words that lie on the photo. They are light in both schemes, and the shade follows them.
    public func onPhoto(_ on: Bool) -> some View { modifier(OnPhoto(on: on)) }
    /// What there is to read on a page with a photo, in the scheme of the person.
    public func photoCard(_ on: Bool) -> some View { modifier(PhotoCard(on: on)) }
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
    @Environment(PhotoHost.self) private var host
    @Environment(\.colorScheme) private var scheme
    func body(content: Content) -> some View {
      content
        .environment(\.colorScheme, on ? .dark : scheme)
        .onGeometryChange(for: CGFloat.self) { $0.frame(in: .global).minY.rounded() } action: {
          if on { host.words = $0 }
        }
    }
  }
  private struct PhotoCard: ViewModifier {
    let on: Bool
    func body(content: Content) -> some View {
      if on {
        let shape = RoundedRectangle(cornerRadius: TupaTokens.Radius.card, style: .continuous)
        content.padding(20)
          .frame(maxWidth: .infinity, alignment: .leading)
          .background { shape.fill(.page.opacity(0.78)).background(.regularMaterial, in: shape) }
      } else {
        content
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
