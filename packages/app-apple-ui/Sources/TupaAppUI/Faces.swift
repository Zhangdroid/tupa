#if os(iOS)
  import SwiftUI
  import TupaTokens

  private func rgb(_ value: UInt32) -> Color {
    func part(_ shift: UInt32) -> Double { Double((value >> shift) & 0xFF) / 255 }
    return Color(.sRGB, red: part(16), green: part(8), blue: part(0))
  }

  /// The first letter of a name on a color that belongs to the person's place in the list.
  /// The same colors as `packages/app-web/src/faces.css`.
  public struct Face: View {
    let name: String
    let index: Int
    let side: CGFloat
    public init(_ name: String, index: Int, side: CGFloat = 32) {
      (self.name, self.index, self.side) = (name, index, side)
    }
    private static let tints: [UInt32] = [
      0xF2C98C, 0xA9CDE0, 0xE3B3A6, 0xB5CFAE, 0xCBBFE0,
    ]
    public var body: some View {
      let tint = Self.tints[index % Self.tints.count]
      FaceMark(
        text: String(name.trimmingCharacters(in: .whitespaces).prefix(1)).uppercased(),
        tint: rgb(tint), side: side)
    }
  }

  private struct FaceMark: View {
    let text: String
    let tint: Color
    let side: CGFloat
    var body: some View {
      Text(text).font(tupaFont(side * 0.44, .bold, relativeTo: .footnote))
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
