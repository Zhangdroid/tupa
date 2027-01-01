import Foundation

/// What a file can be. A document is no `tupa.document`, because assistants that may read notes may
/// read those too, and nobody agreed to that for what they upload. The last one is no
/// built-in type, so that a server of any version takes it.
public enum FileType: String, CaseIterable, Hashable, Sendable {
  case photo = "tupa.photo"
  case video = "tupa.video"
  case audio = "tupa.audio"
  case document = "tupa.file"
  case other = "app.home.other"
}

/// The formats that are known by name. The web app reads the same list.
struct Formats: Sendable {
  static let shared = Formats()
  private var endings: [String: String] = [:]
  private var types: [String: FileType] = [:]

  init() {
    let resources = Bundle.module.resourceURL ?? Bundle.module.bundleURL
    let data = try? Data(contentsOf: resources.appending(path: "formats.json"))
    let kinds = data.flatMap {
      try? JSONDecoder().decode([String: [String: String]].self, from: $0)
    }
    for (kind, own) in kinds ?? [:] {
      for (ending, mime) in own {
        endings[ending] = mime
        types[mime] = kind == "other" ? .other : FileType(rawValue: "tupa." + kind)
      }
    }
  }

  func mime(ofName name: String) -> String? {
    name.split(separator: ".").last.flatMap { endings[$0.lowercased()] }
  }
  /// Nobody is asked for it, and what is unknown is taken like any other.
  func type(of mime: String?) -> FileType {
    guard let mime else { return .other }
    if let known = types[mime] { return known }
    if mime.hasPrefix("image/vnd.") { return .other }
    return switch mime.split(separator: "/").first {
    case "image": .photo
    case "video": .video
    case "audio": .audio
    case "text": .document
    default: .other
    }
  }
}

/// What the bytes are, because a record may not say it, or say it wrong.
public func sniff(_ data: Data) -> String? {
  let head = String(decoding: data.prefix(12).map { $0 < 128 ? $0 : 63 }, as: UTF8.self)
  let bytes = [UInt8](data.prefix(4))
  if head.hasPrefix("%PDF-") { return "application/pdf" }
  if bytes.starts(with: [0x89, 0x50, 0x4E, 0x47]) { return "image/png" }
  if bytes.starts(with: [0xFF, 0xD8, 0xFF]) { return "image/jpeg" }
  if head.hasPrefix("GIF8") { return "image/gif" }
  if head.hasPrefix("RIFF"), head.hasSuffix("WEBP") { return "image/webp" }
  if bytes == [0x49, 0x49, 0x2A, 0] || bytes == [0x4D, 0x4D, 0, 0x2A] { return "image/tiff" }
  if head.hasPrefix("RIFF"), head.hasSuffix("WAVE") { return "audio/wav" }
  if head.hasPrefix("RIFF"), head.hasSuffix("AVI ") { return "video/x-msvideo" }
  if head.hasPrefix("FORM"), head.hasSuffix("AIFF") || head.hasSuffix("AIFC") {
    return "audio/aiff"
  }
  if head.hasPrefix("ID3") { return "audio/mpeg" }
  if head.hasPrefix("fLaC") { return "audio/flac" }
  if head.hasPrefix("MThd") { return "audio/midi" }
  let start = data.prefix(64)
  if head.hasPrefix("OggS") {
    return start.range(of: Data("theora".utf8)) == nil ? "audio/ogg" : "video/ogg"
  }
  if bytes == [0x1A, 0x45, 0xDF, 0xA3] {
    return start.range(of: Data("matroska".utf8)) == nil ? "video/webm" : "video/x-matroska"
  }
  if head.hasPrefix("{\\rtf") { return "application/rtf" }
  // Sound without a label begins with its first frame.
  if bytes.count > 2, bytes[0] == 0xFF, bytes[2] >> 4 != 15, bytes[2] >> 2 & 3 != 3 {
    if bytes[1] & 0xE6 == 0xE2 { return "audio/mpeg" }
    if bytes[1] & 0xF6 == 0xF0 { return "audio/aac" }
  }
  guard head.dropFirst(4).hasPrefix("ftyp") else { return nil }
  // One family of containers, told apart by the four letters of its brand.
  let brand = head.dropFirst(8)
  if ["avif", "avis"].contains(brand) { return "image/avif" }
  if ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].contains(brand) {
    return "image/heic"
  }
  if brand == "qt  " { return "video/quicktime" }
  if brand.hasPrefix("3g") { return "video/3gpp" }
  if brand.hasPrefix("M4A") || brand.hasPrefix("M4B") { return "audio/mp4" }
  if brand.hasPrefix("iso") || brand.hasPrefix("mp4")
    || ["avc1", "M4V ", "MSNV", "dash"].contains(brand)
  {
    return "video/mp4"
  }
  return nil
}
