#if os(iOS)
  import SwiftUI
  import TupaAccount
  import TupaRecords
  import TupaTokens

  private func rgb(_ value: UInt32) -> Color {
    func part(_ shift: UInt32) -> Double { Double((value >> shift) & 0xFF) / 255 }
    return Color(.sRGB, red: part(16), green: part(8), blue: part(0))
  }

  /// What a list says about a person. `zone` holds the file that `assetId` names.
  public struct PersonLook: Hashable, Sendable {
    public let name: String
    public let emoji: String?
    public let assetId: String?
    public let zone: String
    public init(name: String, emoji: String?, assetId: String?, zone: String) {
      (self.name, self.emoji, self.assetId, self.zone) = (name, emoji, assetId, zone)
    }
  }

  /// One person: their own picture or the face that was chosen for them, if there is one. The one who is signed in looks as in the corner of the app, the others are an animal
  /// each. The tint tells them apart as well. Animals and colors are those of `packages/app-web`.
  public struct Face: View {
    let name: String
    let index: Int
    let side: CGFloat
    let look: PersonLook?
    @Environment(AccountStore.self) private var account: AccountStore?
    @Environment(RecordStore.self) private var store: RecordStore?
    @State private var picture: UIImage?
    public init(_ name: String, index: Int, side: CGFloat = 32) {
      (self.name, self.index, self.side, look) = (name, index, side, nil)
    }
    public init(_ look: PersonLook, index: Int, side: CGFloat = 32) {
      (name, self.index, self.side, self.look) = (look.name, index, side, look)
    }
    private static let tints: [UInt32] = [
      0xF2C98C, 0xA9CDE0, 0xE3B3A6, 0xB5CFAE, 0xCBBFE0,
    ]
    private static let animals = ["🦊", "🐳", "🐨", "🐥", "🐼", "🦉", "🐢", "🐰"]
    /// What an app writes for the person who uses it. The name stays when the language changes.
    private static let own: Set = ["Me", "我", "自分", "나", "Moi", "Ich", "Yo"]
    /// Whether a name only means the person who uses the app. To anybody else it says nothing.
    public static func isOwnWord(_ name: String) -> Bool { own.contains(name) }

    public var body: some View {
      if let look, let hash = look.assetId {
        ZStack {
          mark
          if let picture {
            Image(uiImage: picture).resizable().scaledToFill().transition(.opacity)
          }
        }
        .frame(width: side, height: side).clipShape(.circle)
        .animation(.easeOut(duration: 0.24), value: picture == nil)
        .task(id: hash) {
          picture = await store?.file(hash, in: look.zone).flatMap(UIImage.init(data:))
        }
      } else {
        mark
      }
    }

    @ViewBuilder private var mark: some View {
      if let emoji = look?.emoji {
        FaceMark(
          text: emoji, tint: rgb(Self.tints[index % Self.tints.count]), side: side, size: 0.56)
      } else if let account, Self.own.contains(name) || account.user?.name == name {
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
    let people: [PersonLook]
    let label: String
    let side: CGFloat
    public init(_ people: [PersonLook], label: String, side: CGFloat = 32) {
      (self.people, self.label, self.side) = (people, label, side)
    }
    public init(_ names: [String], label: String, side: CGFloat = 32) {
      self.init(
        names.map { PersonLook(name: $0, emoji: nil, assetId: nil, zone: "") }, label: label,
        side: side)
    }
    public var body: some View {
      let most = side > 32 ? 3 : 4
      let shown = people.count > most ? Array(people.prefix(most - 1)) : people
      HStack(spacing: side > 32 ? side * -0.3 : -8) {
        ForEach(Array(shown.enumerated()), id: \.offset) { index, person in
          Face(person, index: index, side: side)
        }
        if people.count > shown.count {
          FaceMark(
            text: "+\(people.count - shown.count)",
            tint: rgb(0xE7E3D6), side: side)
        }
      }
      .accessibilityElement(children: .ignore).accessibilityLabel(label)
    }
  }
#endif
