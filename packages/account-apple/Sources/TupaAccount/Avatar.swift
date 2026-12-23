#if os(iOS)
  import SwiftUI
  import TupaTokens

  /// The signed-in person: the face they chose, else their photo, else a face of their own.
  public struct AccountAvatar: View {
    let size: CGFloat
    /// Changes to make the face tilt its head.
    let nods: Int
    /// Whether the person has come into the circle, from below.
    let isHere: Bool
    @Environment(AccountStore.self) private var account
    @Environment(Preferences.self) private var preferences: Preferences?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    public init(size: CGFloat = TupaTokens.Size.touch, nods: Int = 0, isHere: Bool = true) {
      (self.size, self.nods, self.isHere) = (size, nods, isHere)
    }

    public var body: some View {
      let chosen = preferences?[.face]
      let picture = chosen == nil ? account.photo.flatMap(UIImage.init(data:)) : nil
      let face = chosen ?? PersonFace.first(for: account.user?.id ?? "")
      ZStack {
        Color.behind(face)
        Group {
          if let picture {
            Image(uiImage: picture).resizable().scaledToFill().transition(change)
          } else {
            Text(verbatim: face).font(.system(size: size * 0.52)).fixedSize()
              .keyframeAnimator(initialValue: 0.0, trigger: reduceMotion ? 0 : nods) {
                face, angle in
                face.rotationEffect(.degrees(angle), anchor: UnitPoint(x: 0.5, y: 0.9))
              } keyframes: { _ in
                KeyframeTrack(\.self) {
                  CubicKeyframe(-11, duration: 0.17)
                  CubicKeyframe(9, duration: 0.25)
                  CubicKeyframe(0, duration: 0.28)
                }
              }
              .id(face)
              .transition(change)
          }
        }
        .offset(y: isHere ? 0 : size)
      }
      .frame(width: size, height: size)
      .clipShape(.circle)
      .animation(TupaTokens.Motion.morph, value: face)
      .animation(TupaTokens.Motion.morph, value: picture == nil)
      .accessibilityHidden(true)
    }

    private var change: AnyTransition {
      reduceMotion ? .opacity : .scale(scale: 0.7).combined(with: .opacity)
    }
  }

  /// The signed-in person, standing in a window without the circle around them.
  public struct AccountFigure: View {
    let size: CGFloat
    @Environment(AccountStore.self) private var account
    @Environment(Preferences.self) private var preferences: Preferences?
    public init(size: CGFloat) { self.size = size }

    public var body: some View {
      let look = account.look(face: preferences?[.face])
      Group {
        if let picture = look.photo.flatMap(UIImage.init(data:)) {
          Image(uiImage: picture).resizable().scaledToFill()
            .frame(width: size, height: size).clipShape(.circle)
        } else {
          Text(verbatim: look.face).font(.system(size: size * 0.9)).fixedSize()
        }
      }
      .accessibilityHidden(true)
    }
  }

  extension AccountStore {
    /// How others should see the signed-in person: as in the corner of the app.
    public func look(_ preferences: Preferences) -> (face: String, photo: Data?) {
      look(face: preferences[.face])
    }
    fileprivate func look(face chosen: String?) -> (face: String, photo: Data?) {
      (chosen ?? PersonFace.first(for: user?.id ?? ""), chosen == nil ? photo : nil)
    }
  }

  extension Color {
    // design: the soft colors behind a face, the same in both schemes, as behind a sticker.
    fileprivate static func behind(_ face: String) -> Color {
      switch PersonFace.tint(face) {
      case .sky: Color(red: 0.88, green: 0.94, blue: 0.97)
      case .leaf: Color(red: 0.85, green: 0.94, blue: 0.88)
      case .warm: Color(red: 1, green: 0.91, blue: 0.79)
      case .lilac: Color(red: 0.95, green: 0.88, blue: 0.96)
      }
    }
  }

  /// Someone else: the face they chose, else their photo, else a face of their own.
  struct PersonAvatar: View {
    let person: ServerPerson
    let size: CGFloat
    @Environment(AccountStore.self) private var account
    @State private var picture: UIImage?

    var body: some View {
      let chosen = person.face.flatMap { PersonFace.all.contains($0) ? $0 : nil }
      let face = chosen ?? PersonFace.first(for: person.id)
      let wantsPhoto = chosen == nil && person.photo != nil
      ZStack {
        // Until the photo is here its place stays empty, because another face would flash.
        if !wantsPhoto {
          Color.behind(face)
          Text(verbatim: face).font(.system(size: size * 0.52)).fixedSize()
        } else if let picture {
          Image(uiImage: picture).resizable().scaledToFill().transition(.opacity)
        }
      }
      .frame(width: size, height: size)
      .clipShape(.circle)
      .animation(TupaTokens.Motion.morph, value: picture == nil)
      .accessibilityHidden(true)
      .task(id: person.photo) {
        guard wantsPhoto, let bytes = try? await account.photo(of: person) else { return }
        picture = UIImage(data: bytes)
      }
    }
  }

  /// Stands at the top right of every app and opens the settings.
  public struct AccountAvatarButton: View {
    let label: String
    let action: () -> Void
    @State private var nods = 0
    @State private var isHere = AccountAvatarButton.hasArrived
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// It looks in once for each launch, not on every page.
    @MainActor private static var hasArrived = false

    public init(_ label: String, action: @escaping () -> Void) {
      (self.label, self.action) = (label, action)
    }

    public var body: some View {
      Button {
        nods += 1
        action()
      } label: {
        AccountAvatar(nods: nods, isHere: isHere || reduceMotion)
          // The corners answer too, so that a tap beside the round picture is not lost.
          .contentShape(.rect)
      }
      .buttonStyle(Pressed())
      .accessibilityLabel(label)
      .task {
        guard !isHere else { return }
        Self.hasArrived = true
        // The system still zooms the app open; before that is over, nobody would see it.
        try? await Task.sleep(for: .milliseconds(900))
        withAnimation(.spring(duration: 0.55, bounce: 0.3)) { isHere = true }
        try? await Task.sleep(for: .milliseconds(420))
        nods += 1
      }
    }

    private struct Pressed: ButtonStyle {
      @Environment(\.accessibilityReduceMotion) private var reduceMotion
      func makeBody(configuration: Configuration) -> some View {
        configuration.label
          .scaleEffect(configuration.isPressed && !reduceMotion ? 0.92 : 1)
          .animation(TupaTokens.Motion.lift, value: configuration.isPressed)
      }
    }
  }
#endif
