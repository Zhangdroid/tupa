import Foundation

public enum UploadFormats {
  public static func load() throws -> [String: [String: String]] {
    let resources = Bundle.module.resourceURL ?? Bundle.module.bundleURL
    let data = try Data(contentsOf: resources.appending(path: "formats.json"))
    return try JSONDecoder().decode([String: [String: String]].self, from: data)
  }
}
