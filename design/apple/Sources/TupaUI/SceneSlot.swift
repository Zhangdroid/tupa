#if os(iOS)
  import SwiftUI
  import TupaScenes

  /// Shares one grain canvas between all screens. The scene flies from the slot of one screen to that
  /// of the next.
  @MainActor @Observable public final class SceneHost {
    @ObservationIgnored public let stage: SceneStage
    /// The slots on screen, latest last. While one screen replaces another, both have one.
    @ObservationIgnored private var slots: [(id: UUID, frame: CGRect)] = []
    @ObservationIgnored private var wanted: SceneName
    @ObservationIgnored private var texts: [(id: UUID, frame: CGRect)] = []
    @ObservationIgnored private var grounds: [(id: UUID, height: CGFloat)] = []
    /// A form shows its choice here before it is saved.
    @ObservationIgnored public var preview: SceneName? {
      didSet { stage.show(preview ?? wanted) }
    }
    /// Screens without a slot hide the scene.
    public private(set) var isShown = false

    public init(_ scene: SceneName) {
      wanted = scene
      stage = SceneStage(scene)
    }

    fileprivate func show(_ scene: SceneName) {
      wanted = scene
      if preview == nil { stage.show(scene) }
    }
    fileprivate func place(_ frame: CGRect, of id: UUID) {
      let known = slots.firstIndex { $0.id == id }
      if let known { slots[known].frame = frame } else { slots.append((id, frame)) }
      isShown = true
      // A screen on its way out still moves, but the scene is no longer its own.
      if slots.last?.id == id { stage.move(to: frame, flying: known == nil) }
    }
    fileprivate func leave(_ id: UUID) {
      let owned = slots.last?.id == id
      slots.removeAll { $0.id == id }
      isShown = !slots.isEmpty
      if owned, let last = slots.last { stage.move(to: last.frame, flying: true) }
    }
    fileprivate func text(_ frame: CGRect?, of id: UUID) {
      texts.removeAll { $0.id == id && frame == nil }
      if let frame {
        if let index = texts.firstIndex(where: { $0.id == id }) {
          texts[index].frame = frame
        } else {
          texts.append((id, frame))
        }
      }
      stage.quiet = texts.last?.frame
    }
    func ground(_ height: CGFloat?, of id: UUID) {
      grounds.removeAll { $0.id == id }
      if let height { grounds.append((id, height)) }
      stage.ground = grounds.last?.height
    }
  }

  /// The page-wide canvas. Put it behind all screens.
  public struct SceneBackdrop: View {
    @Environment(SceneHost.self) private var host
    public init() {}
    public var body: some View {
      let shown = host.isShown
      SceneCanvas(host.stage).ignoresSafeArea()
        .opacity(shown ? 1 : 0)
        .animation(.easeOut(duration: shown ? 0.35 : 0.14), value: shown)
        .task(id: shown) {
          // It keeps moving until it has faded out.
          if !shown { try? await Task.sleep(for: .seconds(0.14)) }
          if !Task.isCancelled { host.stage.isHidden = !shown }
        }
        .allowsHitTesting(false).accessibilityHidden(true)
    }
  }

  /// Where a scene stands on a screen. With several scenes, a finger drags from one to the next.
  /// `turning` is how far it has come, from -1 to 1, so that the words can go along. With `turnsOnTap`
  /// a touch shows the next one, and the first follows the last.
  public struct SceneSlot: View {
    let scenes: [SceneName]
    @Binding var index: Int
    @Binding var turning: CGFloat
    private let turnsOnTap: Bool
    @Environment(SceneHost.self) private var host
    @State private var id = UUID()
    @State private var sideways: Bool?

    public init(_ scene: SceneName) { self.init([scene], index: .constant(0)) }
    public init(
      _ scenes: [SceneName], index: Binding<Int>, turning: Binding<CGFloat> = .constant(0),
      turnsOnTap: Bool = false
    ) {
      self.scenes = scenes
      _index = index
      _turning = turning
      self.turnsOnTap = turnsOnTap
    }
    /// The scenes beside it load as well. Without them the picture stands still when the page turns.
    private func show() {
      host.show(scene)
      for next in [index + 1, index - 1] where scenes.indices.contains(next) {
        host.stage.prepare(scenes[next])
      }
      if turnsOnTap { host.stage.prepare(scenes[afterTap]) }
    }
    private var afterTap: Int { (index + 1) % scenes.count }
    private var scene: SceneName { scenes.indices.contains(index) ? scenes[index] : .arch }

    public var body: some View {
      Color.clear
        .contentShape(.rect)
        .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: {
          host.place($0, of: id)
        }
        .onAppear { show() }
        .onDisappear { host.leave(id) }
        .onChange(of: scene) { show() }
        .simultaneousGesture(drag)
        .accessibilityHidden(true)
    }

    private var drag: some Gesture {
      DragGesture(minimumDistance: 0, coordinateSpace: .global)
        .onChanged { value in
          let move = value.translation
          if move == .zero { return host.stage.part(at: value.location, pressed: true) }
          host.stage.part(at: value.location)
          if sideways == nil, hypot(move.width, move.height) > 12 {
            sideways = abs(move.width) > abs(move.height)
          }
          guard sideways == true else { return }
          if let next = neighbour(move.width) {
            host.stage.scrub(scene, scenes[next], abs(move.width) / 260)
            turning = max(-1, min(1, -move.width / 260))
          } else {
            host.stage.turn(move.width / 500)
            turning = 0
          }
        }
        .onEnded { value in
          let move = value.translation.width
          host.stage.unpart()
          host.stage.turn(0)
          if sideways == true, let next = neighbour(move) {
            let speed = abs(value.velocity.width) / 260
            let far = value.predictedEndTranslation.width
            let forward = far * move > 0 && abs(far) > 120
            host.stage.release(forward: forward, speed: forward ? min(speed, 8) : 0)
            if forward { index = next }
          }
          let moved = hypot(value.translation.width, value.translation.height)
          if turnsOnTap, sideways == nil, moved < 10 { index = afterTap }
          turning = 0
          sideways = nil
        }
    }
    private func neighbour(_ move: CGFloat) -> Int? {
      let next = index + (move < 0 ? 1 : -1)
      return scenes.indices.contains(next) ? next : nil
    }
  }

  extension View {
    /// Grains keep out of this text.
    public func quietForScene() -> some View { modifier(QuietText()) }
  }
  private struct QuietText: ViewModifier {
    @Environment(SceneHost.self) private var host
    @State private var id = UUID()
    func body(content: Content) -> some View {
      content
        .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: {
          host.text($0, of: id)
        }
        .onDisappear { host.text(nil, of: id) }
    }
  }
#endif
