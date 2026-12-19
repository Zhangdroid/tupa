import SwiftUI

struct ActionLine: View {
  let name: String
  let size: CGFloat
  init(_ name: String, _ size: CGFloat = 22) {
    self.name = name
    self.size = size
  }
  var body: some View {
    Image("action-" + name).renderingMode(.template).resizable().scaledToFit()
      .frame(width: size, height: size).accessibilityHidden(true)
  }
}

struct Glyph: View {
  let name: String
  let size: CGFloat
  init(_ name: String, _ size: CGFloat = 24) {
    self.size = size
    switch name.lowercased() {
    case "food", "restaurant", "dinner": self.name = "food"
    case "lodging", "stay", "hotel": self.name = "lodging"
    case "idea", "ideas": self.name = "ideas"
    case "expense", "money": self.name = "money"
    case "train", "transport", "transit": self.name = "transport"
    case "flight", "place", "note", "appearance", "language", "sync", "reset", "delete", "info",
      "map", "calendar":
      self.name = name.lowercased()
    default: self.name = "activity"
    }
  }
  var body: some View {
    Image("glyph-" + name).renderingMode(.original).resizable().scaledToFit()
      .frame(width: size, height: size).accessibilityHidden(true)
  }
}

private struct SkySurface: ViewModifier {
  @Environment(\.accessibilityReduceTransparency) var solid
  let radius: CGFloat
  func body(content: Content) -> some View {
    content.background {
      if solid {
        RoundedRectangle(cornerRadius: radius).fill(Color(uiColor: .secondarySystemBackground))
      } else {
        Color.clear.glassEffect(
          .regular.tint(.black.opacity(0.15)), in: .rect(cornerRadius: radius)
        )
        .allowsHitTesting(false)
      }
    }.environment(\.colorScheme, .dark)
  }
}

private struct FieldSurface: ViewModifier {
  @FocusState var focused: Bool
  @Environment(\.accessibilityReduceMotion) var reduce
  @Environment(\.accessibilityReduceTransparency) var solid
  func body(content: Content) -> some View {
    content.focused($focused).textFieldStyle(.plain).font(.custom("Tupa-Text", size: 17))
      .padding(.horizontal, 16).padding(.vertical, 12).frame(minHeight: 50)
      .background {
        if solid {
          RoundedRectangle(cornerRadius: 17).fill(Color(uiColor: .secondarySystemBackground))
        } else {
          Color.clear.glassEffect(.regular, in: .rect(cornerRadius: 17)).allowsHitTesting(false)
        }
      }
      .overlay {
        RoundedRectangle(cornerRadius: 17).strokeBorder(
          Color.accentColor.opacity(focused ? 0.55 : 0), lineWidth: 1.2
        ).allowsHitTesting(false)
      }
      .animation(reduce ? nil : .smooth(duration: 0.22), value: focused)
  }
}

extension View {
  func skySurface(_ radius: CGFloat = 28) -> some View { modifier(SkySurface(radius: radius)) }
  func tupaField() -> some View { modifier(FieldSurface()) }
  func sheetStyle() -> some View {
    self.presentationDragIndicator(.visible).presentationCornerRadius(34)
      .presentationBackground {
        Color.clear.glassEffect(.regular, in: .rect(cornerRadius: 34)).ignoresSafeArea()
          .allowsHitTesting(false)
      }
  }
}

struct FloatingAddButton: View {
  let label: LocalizedStringKey
  let action: () -> Void
  @Environment(\.accessibilityReduceMotion) private var reduce
  @Environment(\.colorScheme) private var scheme
  @ViewState private var opened = false
  var body: some View {
    Button {
      opened.toggle()
      action()
    } label: {
      ActionLine("plus", 26)
        .foregroundStyle(scheme == .dark ? Color.white : Color.primary)
        .rotationEffect(.degrees(!reduce && opened ? 90 : 0))
        .animation(reduce ? nil : .smooth(duration: 0.32), value: opened)
        .frame(width: 40, height: 40)
    }
    .buttonStyle(.glass).buttonBorderShape(.circle)
    .sensoryFeedback(.selection, trigger: opened)
    .accessibilityLabel(Text(label))
    .padding(.trailing, 22).padding(.bottom, 16)
  }
}
