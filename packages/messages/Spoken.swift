import Foundation

/// The locale in which to listen to someone. Speech is known by country, such as `zh-TW`, while a
/// person may read Traditional Chinese in the United States.
public func spokenLocale(_ locale: Locale, among known: [Locale]) -> Locale? {
  let wanted = Locale.Language(identifier: locale.language.maximalIdentifier)
  let usual = Locale.Language(identifier: locale.language.minimalIdentifier)
  let home = Locale.Language(
    components: .init(languageCode: usual.languageCode, script: wanted.script))
  let likely = Locale.Language(identifier: home.maximalIdentifier).region
  let fitting = known.filter {
    let other = Locale.Language(identifier: $0.language.maximalIdentifier)
    return other.languageCode == wanted.languageCode && other.script == wanted.script
  }
  return fitting.first { $0.region == locale.region } ?? fitting.first { $0.region == likely }
    ?? fitting.min { $0.identifier < $1.identifier }
}
