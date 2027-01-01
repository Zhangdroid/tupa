#if os(iOS)
  import SwiftUI
  import TupaTokens

  /// The assistant: a stone of the house with two windows. They light up when somebody is in, blink
  /// when they come on and look around while it works. In between they glance aside or blink now and
  /// then. `Face` of `packages/web/assistant` is the same.
  public struct AssistantFace: View {
    @Environment(\.accessibilityReduceMotion) private var still
    let lit: Bool
    let busy: Bool
    let size: CGFloat
    let look: CGPoint
    @State private var closed = false
    @State private var glance = CGPoint.zero

    /// `lit` once the assistant can answer. `look` says where to, from -1 to 1 to the right and down.
    public init(lit: Bool = true, busy: Bool = false, size: CGFloat = 44, look: CGPoint = .zero) {
      (self.lit, self.busy, self.size, self.look) = (lit, busy, size, look)
    }

    public var body: some View {
      Group {
        if busy && !still {
          // The same way around as on the web, in 2.4 seconds.
          PhaseAnimator(Self.around) { look in
            drawing(look)
          } animation: { _ in
            .easeOut(duration: 0.6)
          }
        } else {
          drawing(still ? .zero : CGPoint(x: near(look.x + glance.x), y: near(look.y + glance.y)))
        }
      }
      .frame(width: size, height: size)
      .task(id: lit && !still) {
        (closed, glance) = (false, .zero)
        guard lit, !still else { return }
        do {
          try await Task.sleep(for: .seconds(0.7))
          try await blink()
          // While it works it looks around anyway.
          while !busy {
            // It rests longer than it moves, and never by the clock.
            try await Task.sleep(for: .seconds(.random(in: 5...9)))
            if Int.random(in: 0..<5) < 3 { try await blink() } else { try await glanceAside() }
          }
        } catch {}
      }
      .accessibilityHidden(true)
    }

    private func blink() async throws {
      withAnimation(.easeIn(duration: 0.16)) { closed = true }
      try await Task.sleep(for: .seconds(0.16))
      withAnimation(.easeOut(duration: 0.16)) { closed = false }
    }
    private func glanceAside() async throws {
      let side: CGFloat = .random() ? 1 : -1
      withAnimation(.easeInOut(duration: 0.45)) {
        glance = CGPoint(x: side * .random(in: 0.6...0.9), y: .random(in: -0.6...0.2))
      }
      try await Task.sleep(for: .seconds(.random(in: 1.1...1.7)))
      withAnimation(.easeInOut(duration: 0.5)) { glance = .zero }
    }
    private func near(_ value: CGFloat) -> CGFloat { min(1, max(-1, value)) }

    private static let around = [
      CGPoint(x: -1, y: 0), CGPoint(x: -0.7, y: -1), CGPoint(x: 1, y: -0.7), CGPoint(x: 0.7, y: 0.4),
    ]

    private var unit: CGFloat { size / 44 }
    private var glow: Color { Color(TupaTokens.ColorValue.glow) }
    private var shade: Color { .stone.mix(with: .black, by: 0.25) }

    /// A point of the 44 by 44 drawing.
    private func at(_ x: CGFloat, _ y: CGFloat) -> UnitPoint { UnitPoint(x: x / 44, y: y / 44) }

    private func drawing(_ look: CGPoint) -> some View {
      ZStack {
        FaceStone().fill(
          LinearGradient(
            stops: [
              .init(color: .stone.mix(with: .white, by: 0.2), location: 0),
              .init(color: .stone, location: 0.45), .init(color: shade, location: 1),
            ], startPoint: at(30, 3), endPoint: at(13, 41)))
        ZStack {
          FaceStone().stroke(
            LinearGradient(
              colors: [.white.opacity(0.32), .white.opacity(0)], startPoint: at(33, 5),
              endPoint: at(18, 26)), lineWidth: 1.5 * unit)
          ZStack {
            window(at: 14.9, look)
            window(at: 29.1, look)
          }
          .modifier(Shift(x: look.x * 2.6 * unit, y: look.y * 1.8 * unit))
        }
        .clipShape(FaceStone())
      }
    }

    private func window(at x: CGFloat, _ look: CGPoint) -> some View {
      ZStack {
        oval(7.6, 6.5, [.lit.opacity(0.55), .lit.opacity(0)])
          .position(x: x * unit, y: 28.5 * unit)
          .opacity(lit ? 1 : 0)
        // The depth of the wall, seen above and beside the window because the light comes from there.
        arch(8.9, 14.2, 1.9)
          .fill(
            LinearGradient(
              colors: [.stone.mix(with: .black, by: 0.72), shade], startPoint: .top,
              endPoint: .bottom)
          )
          .frame(width: 8.9 * unit, height: 14.2 * unit)
          .position(x: (x + 0.35) * unit, y: 21.5 * unit)
        ZStack {
          LinearGradient(
            colors: [.lit, .lit.mix(with: glow, by: 0.4)], startPoint: .top, endPoint: .bottom)
          oval(5, 5.5, [.white, glow, glow.opacity(0)])
            .modifier(Shift(x: look.x * 1.7 * unit, y: (1.3 + look.y * 1.9) * unit))
        }
        .frame(width: 8 * unit, height: 13 * unit)
        .clipShape(arch(8, 13, 1.6))
        .scaleEffect(y: closed ? 0.12 : 1, anchor: .bottom)
        .position(x: x * unit, y: 22 * unit)
        .opacity(lit ? 1 : 0)
      }
      .animation(.easeOut(duration: 0.6), value: lit)
    }

    private func arch(_ width: CGFloat, _ height: CGFloat, _ corner: CGFloat)
      -> UnevenRoundedRectangle
    {
      let (top, bottom) = (width / 2 * unit, corner * unit)
      return UnevenRoundedRectangle(
        topLeadingRadius: top, bottomLeadingRadius: bottom, bottomTrailingRadius: bottom,
        topTrailingRadius: top)
    }

    private func oval(_ across: CGFloat, _ down: CGFloat, _ colors: [Color]) -> some View {
      Ellipse().fill(EllipticalGradient(colors: colors))
        .frame(width: across * 2 * unit, height: down * 2 * unit)
    }
  }

  /// Moves by parts of a pixel. An offset lands on whole ones, and a slow look would tick along.
  private struct Shift: GeometryEffect {
    var x: CGFloat
    var y: CGFloat
    var animatableData: AnimatablePair<CGFloat, CGFloat> {
      get { AnimatablePair(x, y) }
      set { (x, y) = (newValue.first, newValue.second) }
    }
    func effectValue(size: CGSize) -> ProjectionTransform {
      ProjectionTransform(CGAffineTransform(translationX: x, y: y))
    }
  }

  /// A dome that swells a little towards the ground.
  private struct FaceStone: Shape {
    func path(in rect: CGRect) -> Path {
      func at(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
        CGPoint(x: rect.minX + x / 44 * rect.width, y: rect.minY + y / 44 * rect.height)
      }
      var path = Path()
      path.move(to: at(22, 3))
      path.addCurve(to: at(41, 22.6), control1: at(33.6, 3), control2: at(41, 11.2))
      path.addLine(to: at(41, 29.4))
      path.addCurve(to: at(29.4, 41), control1: at(41, 37.4), control2: at(37.4, 41))
      path.addLine(to: at(14.6, 41))
      path.addCurve(to: at(3, 29.4), control1: at(6.6, 41), control2: at(3, 37.4))
      path.addLine(to: at(3, 22.6))
      path.addCurve(to: at(22, 3), control1: at(3, 11.2), control2: at(10.4, 3))
      path.closeSubpath()
      return path
    }
  }
#endif
