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

/// The lead of the matched Wikipedia article, in the reader's language when that wiki has one.
struct LandmarkSummary: Sendable, Equatable {
  let text: String
  let page: URL
}

/// The Wikipedia edition used for introductions: the device language when Tupa supports it.
struct LandmarkWiki: Sendable, Equatable {
  let code: String
  let variant: String?
  var host: String { "\(code).wikipedia.org" }
  static let supported = ["en", "zh", "ja", "ko", "fr", "de", "es"]
  static func preferred(_ identifiers: [String] = Locale.preferredLanguages) -> LandmarkWiki {
    let language = Locale.Language(identifier: identifiers.first ?? "en")
    let code = language.languageCode?.identifier ?? "en"
    guard supported.contains(code) else { return LandmarkWiki(code: "en", variant: nil) }
    guard code == "zh" else { return LandmarkWiki(code: code, variant: nil) }
    let traditional =
      language.script == .hanTraditional
      || ["TW", "HK", "MO"].contains(language.region?.identifier ?? "")
    return LandmarkWiki(code: "zh", variant: traditional ? "zh-hant" : "zh-hans")
  }
}

/// Remembers one kind of lookup per place, and shares a request that is already on its way.
private final class LandmarkShelf<Value: Sendable> {
  let limit: Int
  var cache: [LandmarkQuery: (until: Date, value: Value?)] = [:]
  var pending: [LandmarkQuery: Task<Value?, Never>] = [:]
  init(limit: Int) { self.limit = limit }
}

actor LandmarkLibrary {
  static let shared = LandmarkLibrary()
  private struct Article: Sendable {
    let title: String
    let local: String?
  }
  private let photos = LandmarkShelf<LandmarkImage>(limit: 24)
  private let articles = LandmarkShelf<Article>(limit: 64)
  private let summaries = LandmarkShelf<LandmarkSummary>(limit: 64)
  private let wiki = LandmarkWiki.preferred()
  private var nextRequest = Date.distantPast

  func photo(_ query: LandmarkQuery) async -> LandmarkImage? {
    await remembered(photos, query) { try await self.fetchPhoto(query) }
  }

  func summary(_ query: LandmarkQuery) async -> LandmarkSummary? {
    await remembered(summaries, query) { try await self.fetchSummary(query) }
  }

  private func article(_ query: LandmarkQuery) async -> Article? {
    await remembered(articles, query) { try await self.fetchArticle(query) }
  }

  private func remembered<Value: Sendable>(
    _ shelf: LandmarkShelf<Value>, _ query: LandmarkQuery,
    _ work: @escaping @Sendable () async throws -> Value?
  ) async -> Value? {
    if let hit = shelf.cache[query], hit.until > .now { return hit.value }
    if let task = shelf.pending[query] { return await task.value }
    let task = Task { try? await work() }
    shelf.pending[query] = task
    let result = await task.value
    shelf.pending[query] = nil
    if shelf.cache.count >= shelf.limit,
      let oldest = shelf.cache.min(by: { $0.value.until < $1.value.until })
    {
      shelf.cache[oldest.key] = nil
    }
    shelf.cache[query] = (Date().addingTimeInterval(result == nil ? 180 : 86400), result)
    return result
  }

  private func get(_ url: URL, language: String? = nil) async throws -> Data {
    let hosts =
      [
        "www.wikidata.org", "commons.wikimedia.org", "upload.wikimedia.org", "thumb.wikimedia.org",
      ] + LandmarkWiki.supported.map { "\($0).wikipedia.org" }
    guard url.scheme == "https", let host = url.host, hosts.contains(host) else {
      throw URLError(.badURL)
    }
    let slot = max(nextRequest, Date())
    nextRequest = slot.addingTimeInterval(0.25)
    if slot > Date() { try await Task.sleep(for: .seconds(max(0, slot.timeIntervalSinceNow))) }
    var request = URLRequest(url: url, timeoutInterval: 8)
    request.setValue(
      "TupaTrip/0.1 (https://github.com/Zhangdroid/tupa)", forHTTPHeaderField: "User-Agent")
    if let language { request.setValue(language, forHTTPHeaderField: "Accept-Language") }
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
  private struct Summary: Decodable {
    struct Links: Decodable {
      struct Page: Decodable { var page: URL }
      var mobile: Page?
      var desktop: Page?
    }
    var type: String
    var extract: String?
    var links: Links?
    enum CodingKeys: String, CodingKey {
      case type, extract
      case links = "content_urls"
    }
  }

  /// The one English Wikipedia article near the place whose name or label matches its title.
  private func fetchArticle(_ query: LandmarkQuery) async throws -> Article? {
    let nearby: Nearby = try await api(
      "www.wikidata.org",
      ["list": "geosearch", "gscoord": query.area, "gsradius": "1400", "gslimit": "50"])
    let ids = nearby.query.geosearch.map(\.title)
    guard !ids.isEmpty else { return nil }
    let local = wiki.code == "en" ? nil : "\(wiki.code)wiki"
    let places: Entities = try await api(
      "www.wikidata.org",
      [
        "action": "wbgetentities", "ids": ids.joined(separator: "|"), "props": "labels|sitelinks",
        "languages": "en|zh|zh-hans|zh-hant|ja|ko|de|es|fr",
        "sitefilter": ["enwiki", local].compactMap { $0 }.joined(separator: "|"),
      ])
    let matches = ids.compactMap { id -> Article? in
      guard let entity = places.entities[id], let title = entity.sitelinks?["enwiki"]?.title else {
        return nil
      }
      guard
        LandmarkQuery.key(title) == query.name
          || entity.labels?.values.contains(where: { LandmarkQuery.key($0.value) == query.name })
            == true
      else { return nil }
      return Article(title: title, local: local.flatMap { entity.sitelinks?[$0]?.title })
    }
    guard matches.count == 1 else { return nil }
    return matches.first
  }

  private func fetchPhoto(_ query: LandmarkQuery) async throws -> LandmarkImage? {
    guard let title = await article(query)?.title else { return nil }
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

  /// The article's lead from the REST summary, which skips disambiguation pages.
  private func fetchSummary(_ query: LandmarkQuery) async throws -> LandmarkSummary? {
    guard let article = await article(query) else { return nil }
    if let local = article.local,
      let summary = try? await summary(of: local, on: wiki)
    {
      return summary
    }
    return try await summary(of: article.title, on: LandmarkWiki(code: "en", variant: nil))
  }

  private func summary(of title: String, on wiki: LandmarkWiki) async throws -> LandmarkSummary? {
    var allowed = CharacterSet.urlPathAllowed
    allowed.remove(charactersIn: "/?#")
    guard
      let name = title.replacingOccurrences(of: " ", with: "_")
        .addingPercentEncoding(withAllowedCharacters: allowed)
    else { return nil }
    var url = URLComponents()
    url.scheme = "https"
    url.host = wiki.host
    url.percentEncodedPath = "/api/rest_v1/page/summary/" + name
    guard let target = url.url else { throw URLError(.badURL) }
    let result = try JSONDecoder().decode(
      Summary.self, from: await get(target, language: wiki.variant))
    let text = (result.extract ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    guard result.type == "standard", text.count >= 40,
      let page = result.links?.mobile?.page ?? result.links?.desktop?.page,
      page.scheme == "https", page.host?.hasSuffix(".wikipedia.org") == true
    else { return nil }
    return LandmarkSummary(text: text, page: page)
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
            LandmarkCredits(photo: photo)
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
  }

  /// Author and license of a Wikimedia photo, and the article an introduction came from.
  struct LandmarkCredits: View {
    var photo: LandmarkImage?
    var summary: LandmarkSummary? = nil
    var body: some View {
      ViewThatFits(in: .horizontal) {
        HStack(spacing: 8) { links }
        VStack(alignment: .leading, spacing: 0) { links }
      }.font(.caption).tint(.secondary)
    }
    @ViewBuilder private var links: some View {
      if let summary {
        Link(destination: summary.page) { Text("Wikipedia").frame(minHeight: 44) }
          .accessibilityLabel("Read more on Wikipedia")
      }
      if let photo {
        Link(destination: photo.source) { Text("Photo by \(photo.author)").frame(minHeight: 44) }
        Link(destination: photo.terms) { Text(photo.license).frame(minHeight: 44) }
      }
    }
  }
#endif
