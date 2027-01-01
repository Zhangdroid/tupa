import SwiftUI

extension Color {
  /// Follows light and dark mode.
  public init(_ pair: TupaTokens.Pair) {
    #if os(iOS)
      self.init(
        uiColor: UIColor { traits in
          UIColor(Color(argb: traits.userInterfaceStyle == .dark ? pair.dark : pair.light))
        })
    #else
      self.init(argb: pair.light)
    #endif
  }
  private init(argb: UInt32) {
    func part(_ shift: UInt32) -> Double { Double((argb >> shift) & 0xFF) / 255 }
    self.init(.sRGB, red: part(16), green: part(8), blue: part(0), opacity: part(24))
  }
}

extension ShapeStyle where Self == Color {
  public static var ink: Color { Color(TupaTokens.ColorValue.ink) }
  public static var onInk: Color { Color(TupaTokens.ColorValue.onInk) }
  public static var muted: Color { Color(TupaTokens.ColorValue.muted) }
  public static var page: Color { Color(TupaTokens.ColorValue.page) }
  /// What lies on the page, such as a card.
  public static var surface: Color { Color(TupaTokens.ColorValue.surface) }
  /// Darkens a photo under words. It is the same in both schemes.
  public static var shade: Color { Color(TupaTokens.ColorValue.shade) }
  public static var onPhoto: Color { Color(TupaTokens.ColorValue.onPhoto) }
  public static var stone: Color { Color(TupaTokens.ColorValue.stone) }
  public static var lit: Color { Color(TupaTokens.ColorValue.lit) }
  public static var line: Color { Color(TupaTokens.ColorValue.line) }
  public static var recess: Color { Color(TupaTokens.ColorValue.recess) }
  /// The chosen one in a row of choices, which lies on `field`.
  public static var raised: Color { Color(TupaTokens.ColorValue.raised) }
  /// What can be filled in or belongs together, on the page itself. In dark mode it is lighter than
  /// the page, where `recess` would vanish.
  public static var field: Color { Color(TupaTokens.ColorValue.surfaceSoft) }
  /// Tell a cold value from a warm one. The value itself is always written too.
  public static var cool: Color { Color(TupaTokens.ColorValue.cool) }
  public static var warm: Color { Color(TupaTokens.ColorValue.warm) }
  /// A map is paper with signs, see Maps in packages/shared/design/language.md.
  public static var mapPaper: Color { Color(TupaTokens.ColorValue.mapPaper) }
  public static var mapPanel: Color { Color(TupaTokens.ColorValue.mapPanel) }
  public static var mapSign: Color { Color(TupaTokens.ColorValue.mapSign) }
  public static var onMapSign: Color { Color(TupaTokens.ColorValue.onMapSign) }
  public static var mapQuiet: Color { Color(TupaTokens.ColorValue.mapQuiet) }
  public static var danger: Color { Color(TupaTokens.ColorValue.danger) }
}

/// Tupa Rounded when the app bundles it, otherwise the rounded system font. It follows the text size
/// that the person chose.
///
/// Our font has the characters of Simplified Chinese. Traditional Chinese and Japanese would mix it
/// with the system font inside one word, so there it writes only the Latin letters and numbers.
public func tupaFont(
  _ size: CGFloat, _ weight: Font.Weight = .regular, relativeTo style: Font.TextStyle = .body
) -> Font {
  #if os(iOS)
    if let family = tupaFamily {
      return .custom(family, size: size, relativeTo: style).weight(weight)
    }
  #endif
  return .system(style, design: .rounded, weight: weight)
}

#if os(iOS)
  private let tupaFamily: String? = {
    let language = Bundle.main.preferredLocalizations.first ?? ""
    let latin = language.hasPrefix("zh-Hant") || language.hasPrefix("ja")
    return [latin ? TupaTokens.fontFamily + " Latin" : nil, TupaTokens.fontFamily]
      .compactMap(\.self).first(where: UIFont.familyNames.contains)
  }()
#endif
