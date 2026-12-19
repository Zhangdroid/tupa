import Foundation

struct CoverPhoto: Codable, Equatable, Identifiable {
  var id: String
  var url: URL
  var author: String
  var profile: URL
  var page: URL
  var thumb: URL
}

private actor PhotoSearchCache {
  static let shared = PhotoSearchCache()
  private var entries: [String: (Date, [CoverPhoto])] = [:]
  func search(_ query: String) async throws -> [CoverPhoto] {
    let key = query.lowercased()
    if let (date, photos) = entries[key], Date().timeIntervalSince(date) < 86400 { return photos }
    let result = try await CoverPhotoService.fetch(query)
    if entries.count >= 40, let oldest = entries.min(by: { $0.value.0 < $1.value.0 })?.key {
      entries[oldest] = nil
    }
    entries[key] = (.now, result)
    return result
  }
}

enum CoverPhotoService {
  static let origin = URL(string: "https://tupa.one/api/photos")!

  static func search(_ query: String) async throws -> [CoverPhoto] {
    try await PhotoSearchCache.shared.search(query)
  }
  fileprivate static func fetch(_ query: String) async throws -> [CoverPhoto] {
    var components = URLComponents(
      url: origin.appending(path: "search"), resolvingAgainstBaseURL: false)!
    components.queryItems = [URLQueryItem(name: "query", value: query)]
    var request = URLRequest(url: components.url!)
    request.timeoutInterval = 6
    let (data, response) = try await URLSession.shared.data(for: request)
    guard (response as? HTTPURLResponse)?.statusCode == 200 else {
      throw URLError(.badServerResponse)
    }
    let result = try JSONDecoder().decode(PhotosReply.self, from: data)
    return result.photos.compactMap { photo in
      guard let raw = URL(string: photo.url), let thumb = URL(string: photo.thumb),
        let profile = URL(string: photo.authorUrl), let page = URL(string: photo.pageUrl)
      else { return nil }
      var sized = URLComponents(url: raw, resolvingAgainstBaseURL: false)
      let prior = sized?.queryItems ?? []
      sized?.queryItems =
        prior + [
          URLQueryItem(name: "w", value: "1080"), URLQueryItem(name: "q", value: "80"),
          URLQueryItem(name: "fm", value: "jpg"), URLQueryItem(name: "fit", value: "crop"),
        ]
      guard let url = sized?.url else { return nil }
      return CoverPhoto(
        id: photo.id, url: url, author: photo.author, profile: profile, page: page, thumb: thumb)
    }
  }

  static func track(_ photo: CoverPhoto) async {
    var components = URLComponents(
      url: origin.appending(path: "download"), resolvingAgainstBaseURL: false)!
    components.queryItems = [URLQueryItem(name: "id", value: photo.id)]
    var request = URLRequest(url: components.url!)
    request.httpMethod = "POST"
    request.timeoutInterval = 6
    _ = try? await URLSession.shared.data(for: request)
  }
}

private struct PhotosReply: Decodable { var photos: [Photo] }
private struct Photo: Decodable {
  var id: String
  var url: String
  var thumb: String
  var author: String
  var authorUrl: String
  var pageUrl: String
}
