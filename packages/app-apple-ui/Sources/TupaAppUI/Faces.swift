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
    public init(_ name: String, index: Int) { (self.name, self.index) = (name, index) }
    private static let tints: [UInt32] = [
      0xF2C98C, 0xA9CDE0, 0xE3B3A6, 0xB5CFAE, 0xCBBFE0,
    ]
    public var body: some View {
      let tint = Self.tints[index % Self.tints.count]
      FaceMark(
        text: String(name.trimmingCharacters(in: .whitespaces).prefix(1)).uppercased(),
        tint: rgb(tint))
    }
  }

  private struct FaceMark: View {
    let text: String
    let tint: Color
    var body: some View {
      Text(text).font(tupaFont(14, .bold, relativeTo: .footnote))
        .foregroundStyle(.ink)
        .frame(width: 32, height: 32).background(tint, in: .circle)
        .environment(\.colorScheme, .light)
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
    }
  }

  /// Who comes along. More than four people become three and a number.
  public struct Faces: View {
    let names: [String]
    let label: String
    public init(_ names: [String], label: String) { (self.names, self.label) = (names, label) }
    public var body: some View {
      let shown = names.count > 4 ? Array(names.prefix(3)) : names
      HStack(spacing: -8) {
        ForEach(Array(shown.enumerated()), id: \.offset) { index, name in
          Face(name, index: index)
        }
        if names.count > shown.count {
          FaceMark(
            text: "+\(names.count - shown.count)",
            tint: rgb(0xE7E3D6))
        }
      }
      .accessibilityElement(children: .ignore).accessibilityLabel(label)
    }
  }
#endif
