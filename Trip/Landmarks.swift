import Foundation

struct LandmarkQuery: Hashable, Sendable {
  let name: String
  let area: String
  init?(title: String, latitude: Double?, longitude: Double?) {
    guard let latitude, let longitude, (-90...90).contains(latitude),
      (-180...180).contains(longitude)
    else { return nil }
    name = Self.key(title)
    guard name.count >= 2 else { return nil }
    // Only the approximate grid cell leaves the device, never itinerary text.
    let lat = (latitude * 100).rounded() / 100
    let lon = (longitude * 100).rounded() / 100
    area = "\(lat)|\(lon)"
  }
  static func key(_ name: String) -> String {
    name.folding(
      options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive],
      locale: Locale(identifier: "en_US_POSIX")
    ).filter { $0.isLetter || $0.isNumber }
  }
}

struct LandmarkImage: Sendable {
  let data: Data
  let source: URL
  let author: String
  let license: String
  let terms: URL
}

actor LandmarkLibrary {
  static let shared = LandmarkLibrary()
  private var cache: [LandmarkQuery: (Date, LandmarkImage?)] = [:]
  private var pending: [LandmarkQuery: Task<LandmarkImage?, Never>] = [:]
  private var nextRequest = Date.distantPast

  func photo(_ query: LandmarkQuery) async -> LandmarkImage? {
    if let (until, result) = cache[query], until > .now { return result }
    if let task = pending[query] { return await task.value }
    let task = Task { try? await self.fetch(query) }
    pending[query] = task
    let result = await task.value
    pending[query] = nil
    if cache.count >= 24, let oldest = cache.min(by: { $0.value.0 < $1.value.0 }) {
      cache[oldest.key] = nil
    }
    cache[query] = (Date().addingTimeInterval(result == nil ? 180 : 86400), result)
    return result
  }

  private func get(_ url: URL) async throws -> Data {
    guard url.scheme == "https", let host = url.host,
      [
        "www.wikidata.org", "en.wikipedia.org", "commons.wikimedia.org", "upload.wikimedia.org",
        "thumb.wikimedia.org",
      ].contains(host)
    else { throw URLError(.badURL) }
    let slot = max(nextRequest, Date())
    nextRequest = slot.addingTimeInterval(0.25)
    if slot > Date() { try await Task.sleep(for: .seconds(max(0, slot.timeIntervalSinceNow))) }
    var request = URLRequest(url: url, timeoutInterval: 8)
    request.setValue(
      "TupaTrip/0.1 (https://github.com/Zhangdroid/tupa)", forHTTPHeaderField: "User-Agent")
    let (data, response) = try await URLSession.shared.data(for: request)
    guard (response as? HTTPURLResponse)?.statusCode == 200, data.count < 4_000_000 else {
      throw URLError(.badServerResponse)
    }
    return data
  }

  private func api<T: Decodable>(_ host: String, _ params: [String: String]) async throws -> T {
    var url = URLComponents()
    url.scheme = "https"
    url.host = host
    url.path = "/w/api.php"
    var items = ["format": "json", "formatversion": "2", "action": "query"]
    items.merge(params) { _, new in new }
    url.queryItems = items.sorted { $0.key < $1.key }.map {
      URLQueryItem(name: $0.key, value: $0.value)
    }
    guard let target = url.url else { throw URLError(.badURL) }
    return try JSONDecoder().decode(T.self, from: await get(target))
  }

  private struct Nearby: Decodable {
    struct Result: Decodable { var geosearch: [Place] }
    struct Place: Decodable { var title: String }
    var query: Result
  }
  private struct Entities: Decodable {
    struct Entity: Decodable {
      var labels: [String: Label]?
      var sitelinks: [String: Article]?
    }
    struct Label: Decodable { var value: String }
    struct Article: Decodable { var title: String }
    var entities: [String: Entity]
  }
  private struct Pages: Decodable {
    struct Result: Decodable { var pages: [Page] }
    struct Page: Decodable {
      var pageimage: String?
      var imageinfo: [Info]?
    }
    struct Info: Decodable {
      var thumburl: URL
      var descriptionurl: URL
      var extmetadata: [String: Field]
    }
    struct Field: Decodable { var value: String }
    var query: Result
  }

  private func fetch(_ query: LandmarkQuery) async throws -> LandmarkImage? {
    let nearby: Nearby = try await api(
      "www.wikidata.org",
      ["list": "geosearch", "gscoord": query.area, "gsradius": "1400", "gslimit": "50"])
    let ids = nearby.query.geosearch.map(\.title)
    guard !ids.isEmpty else { return nil }
    let places: Entities = try await api(
      "www.wikidata.org",
      [
        "action": "wbgetentities", "ids": ids.joined(separator: "|"), "props": "labels|sitelinks",
        "languages": "en|zh|zh-hans|zh-hant|ja|ko|de|es|fr", "sitefilter": "enwiki",
      ])
    let matches = ids.compactMap { id -> String? in
      guard let entity = places.entities[id], let title = entity.sitelinks?["enwiki"]?.title else {
        return nil
      }
      guard
        LandmarkQuery.key(title) == query.name
          || entity.labels?.values.contains(where: { LandmarkQuery.key($0.value) == query.name })
            == true
      else { return nil }
      return title
    }
    guard matches.count == 1, let title = matches.first else { return nil }
    let pages: Pages = try await api(
      "en.wikipedia.org",
      ["titles": title, "prop": "pageimages", "piprop": "name", "pilicense": "free"])
    guard let file = pages.query.pages.first?.pageimage,
      ["jpg", "jpeg", "png", "webp"].contains((file as NSString).pathExtension.lowercased()),
      !file.lowercased().contains("logo")
    else { return nil }
    let commons: Pages = try await api(
      "commons.wikimedia.org",
      [
        "titles": "File:" + file, "prop": "imageinfo", "iiprop": "extmetadata|url",
        "iiurlwidth": "800", "iiextmetadatafilter": "LicenseShortName|Artist|LicenseUrl",
      ])
    guard let info = commons.query.pages.first?.imageinfo?.first,
      info.descriptionurl.host == "commons.wikimedia.org", info.descriptionurl.scheme == "https",
      let license = info.extmetadata["LicenseShortName"]?.value,
      license.hasPrefix("CC BY ") || license.hasPrefix("CC BY-SA ") || license == "CC0",
      let link = info.extmetadata["LicenseUrl"]?.value, let terms = URL(string: link),
      terms.host == "creativecommons.org", terms.scheme == "https",
      let artist = info.extmetadata["Artist"]?.value
    else { return nil }
    let author = artist.replacingOccurrences(of: "<[^>]*>", with: "", options: .regularExpression)
      .replacingOccurrences(of: "&amp;", with: "&").trimmingCharacters(in: .whitespacesAndNewlines)
    guard !author.isEmpty, author.count <= 120 else { return nil }
    let bytes = try await get(info.thumburl)
    return LandmarkImage(
      data: bytes, source: info.descriptionurl, author: author, license: license, terms: terms)
  }
}

#if os(iOS)
  import SwiftUI

  struct LandmarkArtwork: View {
    let stop: Stop
    var iconSize: CGFloat? = nil
    @AppStorage("showLandmarkPhotos") private var enabled = true
    @Environment(\.accessibilityReduceMotion) private var reduce
    @ViewState private var visible = false
    @ViewState private var loaded: LandmarkQuery?
    @ViewState private var photo: LandmarkImage?
    @ViewState private var bitmap: UIImage?

    private var query: LandmarkQuery? {
      guard enabled, stop.kind.lowercased() == "activity" else { return nil }
      return LandmarkQuery(title: stop.title, latitude: stop.latitude, longitude: stop.longitude)
    }

    var body: some View {
      Group {
        if let iconSize {
          ZStack {
            if loaded == query, enabled, let bitmap {
              Image(uiImage: bitmap).resizable().scaledToFill()
                .frame(width: iconSize + 10, height: iconSize + 10)
                .clipShape(.rect(cornerRadius: 9)).accessibilityHidden(true)
            } else {
              Glyph(stop.kind, iconSize)
            }
          }.frame(width: iconSize + 10, height: iconSize + 10)
            .onScrollVisibilityChange(threshold: 0.1) { visible = $0 }
        } else if loaded == query, enabled, let photo, let bitmap {
          VStack(alignment: .leading, spacing: 4) {
            Link(destination: photo.source) {
              Image(uiImage: bitmap).resizable().scaledToFit()
                .clipShape(.rect(cornerRadius: 20))
            }.accessibilityLabel("Photo of \(stop.title) on Wikimedia Commons")
            ViewThatFits(in: .horizontal) {
              HStack(spacing: 8) { credits(photo) }
              VStack(alignment: .leading, spacing: 0) { credits(photo) }
            }.font(.caption).tint(.secondary)
          }.padding(.top, 16).transition(.opacity)
        } else {
          Color.clear.frame(height: 0).accessibilityHidden(true)
        }
      }
      .task(id: iconSize == nil || visible ? query : nil) {
        guard let query, iconSize == nil || visible, loaded != query else { return }
        if iconSize != nil { try? await Task.sleep(for: .milliseconds(350)) }
        guard !Task.isCancelled, let result = await LandmarkLibrary.shared.photo(query),
          let image = UIImage(data: result.data), !Task.isCancelled
        else { return }
        let width: CGFloat = iconSize == nil ? 960 : 148
        let prepared = await image.byPreparingThumbnail(ofSize: CGSize(width: width, height: width))
        guard !Task.isCancelled else { return }
        withAnimation(reduce ? nil : .smooth(duration: 0.34)) {
          bitmap = prepared ?? image
          photo = result
          loaded = query
        }
      }
    }
    @ViewBuilder private func credits(_ photo: LandmarkImage) -> some View {
      Link(destination: photo.source) { Text("Photo by \(photo.author)").frame(minHeight: 44) }
      Link(destination: photo.terms) { Text(photo.license).frame(minHeight: 44) }
    }
  }
#endif
