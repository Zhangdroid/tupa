import Foundation

/// The look of our maps, the same as on the web. See `build.ts`.
public enum MapStyle {
  /// A style with the names of places in this language, as far as the map has them.
  public static func json(dark: Bool, language: String) throws -> Data {
    guard let file = Bundle.module.url(forResource: dark ? "dark" : "light", withExtension: "json")
    else { throw CocoaError(.fileNoSuchFile) }
    guard
      var style = try JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any],
      var layers = style["layers"] as? [[String: Any]]
    else { throw CocoaError(.fileReadCorruptFile) }
    let short = String(language.prefix { $0 != "-" })
    let names = (short == language ? [language] : [language, short]).map { ["get", "name:\($0)"] }
    for index in layers.indices {
      guard var layout = layers[index]["layout"] as? [String: Any],
        let known = layout["text-field"] as? [Any]
      else { continue }
      layout["text-field"] = ["coalesce"] + names + known.dropFirst()
      layers[index]["layout"] = layout
    }
    style["layers"] = layers
    return try JSONSerialization.data(withJSONObject: style)
  }

  /// The same as a file, which the engine of the map reads.
  public static func file(dark: Bool, language: String) -> URL? {
    let name = "tupa-map-\(dark ? "dark" : "light")-\(language).json"
    let url = FileManager.default.temporaryDirectory.appending(path: name)
    guard let json = try? json(dark: dark, language: language) else { return nil }
    // Another version of the app may have left an older one.
    if (try? Data(contentsOf: url)) != json { try? json.write(to: url, options: .atomic) }
    return url
  }
}
