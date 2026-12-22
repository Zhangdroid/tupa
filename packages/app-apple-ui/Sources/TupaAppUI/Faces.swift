#if os(iOS)
  import SwiftUI
  import TupaAccount
  import TupaTokens

  private func rgb(_ value: UInt32) -> Color {
    func part(_ shift: UInt32) -> Double { Double((value >> shift) & 0xFF) / 255 }
    return Color(.sRGB, red: part(16), green: part(8), blue: part(0))
  }

  /// One person. The one who is signed in looks as in the corner of the app, the others are an animal
  /// each. The tint tells them apart as well. Animals and colors are those of `packages/app-web`.
  public struct Face: View {
    let name: String
    let index: Int
    let side: CGFloat
    @Environment(AccountStore.self) private var account: AccountStore?
    public init(_ name: String, index: Int, side: CGFloat = 32) {
      (self.name, self.index, self.side) = (name, index, side)
    }
    private static let tints: [UInt32] = [
      0xF2C98C, 0xA9CDE0, 0xE3B3A6, 0xB5CFAE, 0xCBBFE0,
    ]
    private static let animals = ["🦊", "🐳", "🐨", "🐥", "🐼", "🦉", "🐢", "🐰"]
    /// What an app writes for the person who uses it. The name stays when the language changes.
    private static let own: Set = ["Me", "我"]

    public var body: some View {
      if let account, Self.own.contains(name) || account.user?.name == name {
        AccountAvatar(size: side)
      } else {
        FaceMark(
          text: Self.animals[index % Self.animals.count],
          tint: rgb(Self.tints[index % Self.tints.count]), side: side, size: 0.56)
      }
    }
  }

  private struct FaceMark: View {
    let text: String
    let tint: Color
    let side: CGFloat
    var size: CGFloat = 0.44
    var body: some View {
      Text(text).font(tupaFont(side * size, .bold, relativeTo: .footnote))
        .foregroundStyle(.ink)
        .frame(width: side, height: side).background(tint, in: .circle)
        .environment(\.colorScheme, .light)
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
    }
  }

  /// Who comes along. More than four people become three and a number. Larger ones, as in a toolbar,
  /// lie closer together.
  public struct Faces: View {
    let names: [String]
    let label: String
    let side: CGFloat
    public init(_ names: [String], label: String, side: CGFloat = 32) {
      (self.names, self.label, self.side) = (names, label, side)
    }
    public var body: some View {
      let most = side > 32 ? 3 : 4
      let shown = names.count > most ? Array(names.prefix(most - 1)) : names
      HStack(spacing: side > 32 ? side * -0.3 : -8) {
        ForEach(Array(shown.enumerated()), id: \.offset) { index, name in
          Face(name, index: index, side: side)
        }
        if names.count > shown.count {
          FaceMark(
            text: "+\(names.count - shown.count)",
            tint: rgb(0xE7E3D6), side: side)
        }
      }
      .accessibilityElement(children: .ignore).accessibilityLabel(label)
    }
  }
#endif
