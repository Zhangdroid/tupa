import Foundation
import SwiftUI

/// What someone wrote, with every web address in it as a link, without the full stop or the bracket
/// after it. A long one shows where it leads. The same as `Linked` in `packages/app-web/src/parts`.
public func withLinks(_ text: String) -> AttributedString {
  let address = /https?:\/\/[^\s<>"“”「」《》，。；！？、（）]+/
  var whole = AttributedString()
  var from = text.startIndex
  for match in text.matches(of: address) {
    var found = text[match.range]
    while let last = found.last, ".,;:!?)]'’".contains(last) { found.removeLast() }
    guard let url = URL(string: String(found)), let host = url.host() else { continue }
    whole += AttributedString(String(text[from..<match.range.lowerBound]))
    let isShort = ["", "/"].contains(url.path()) && url.query() == nil && url.fragment() == nil
    let name = host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
    var link = AttributedString(name + (isShort ? "" : "/…"))
    link.link = url
    link.underlineStyle = .single
    whole += link
    from = found.endIndex
  }
  whole += AttributedString(String(text[from...]))
  return whole
}
