#if os(iOS)
  import SwiftUI
  import TupaTokens
  import TupaUI

  /// A photo on a page. A tap brings it to the middle of the screen, as large as it fits, while
  /// everything behind it blurs. A tap, the button or a drag sends it back.
  public struct ZoomPhoto: View {
    let address: URL
    let size: CGSize
    let ratio: CGFloat
    let radius: CGFloat
    let label: String
    let close: String
    let credit: AttributedString
    @State private var frame = CGRect.zero
    @State private var open = false

    /// `ratio` is that of the picture on the page, which may cut the photo. `size` is the photo's own.
    public init(
      _ address: URL, size: CGSize, ratio: CGFloat, radius: CGFloat, label: String, close: String,
      credit: AttributedString
    ) {
      (self.address, self.size, self.ratio, self.radius) = (address, size, ratio, radius)
      (self.label, self.close, self.credit) = (label, close, credit)
    }

    public var body: some View {
      Button { show(true) } label: {
        WebPicture(address).aspectRatio(ratio, contentMode: .fit)
          .background(.field)
          .clipShape(.rect(cornerRadius: radius, style: .continuous))
          .contentShape(.rect)
      }
      .buttonStyle(.plain)
      // The large one is this one, so its place stays empty meanwhile.
      .opacity(open ? 0 : 1)
      .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { frame = $0 }
      .accessibilityLabel(label)
      .fullScreenCover(isPresented: Binding(get: { open }, set: { show($0) })) {
        Enlarged(photo: self, from: frame) { show(false) }
          .presentationBackground(.clear)
      }
    }
    /// The photo moves by itself. The screen that holds it must not slide.
    private func show(_ on: Bool) {
      withTransaction(\.disablesAnimations, true) { open = on }
    }
  }

  private struct Enlarged: View {
    let photo: ZoomPhoto
    let from: CGRect
    let done: () -> Void
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var open = false
    @State private var drag = CGSize.zero

    var body: some View {
      GeometryReader { area in
        let edge = area.frame(in: .global).origin
        let start = from.offsetBy(dx: -edge.x, dy: -edge.y)
        let end = fit(in: area.size)
        let rect = open || reduceMotion ? end : start
        let pull = min(1, hypot(drag.width, drag.height) / 400)
        ZStack {
          Rectangle().fill(.ultraThinMaterial)
            .overlay { Color.shade.opacity(0.45) }
            .opacity(open ? 1 - pull * 0.6 : 0)
          WebPicture(photo.address)
            .frame(width: rect.width, height: rect.height)
            .clipShape(.rect(cornerRadius: photo.radius, style: .continuous))
            .scaleEffect(1 - pull * 0.15)
            .position(x: rect.midX, y: rect.midY)
            .offset(drag)
            .opacity(open || !reduceMotion ? 1 : 0)
          Text(photo.credit).font(tupaFont(13, relativeTo: .caption))
            .foregroundStyle(.muted).tint(.muted).multilineTextAlignment(.center)
            .frame(width: max(0, area.size.width - 32))
            .position(x: area.size.width / 2, y: min(end.maxY + 32, area.size.height - 60))
            .opacity(open ? 1 - pull : 0)
        }
        .contentShape(.rect)
        .onTapGesture(perform: close)
        .gesture(
          DragGesture(minimumDistance: 10)
            .onChanged { drag = $0.translation }
            .onEnded { value in
              if hypot(value.translation.width, value.translation.height) > 90 {
                close()
              } else {
                withAnimation(TupaTokens.Motion.trail) { drag = .zero }
              }
            }
        )
      }
      .ignoresSafeArea()
      .overlay(alignment: .topTrailing) {
        Button(action: close) {
          IconLabel(photo.close, .close, size: 24).frame(width: 44, height: 44)
            .contentShape(.circle)
        }
        .buttonStyle(.plain)
        .glassEffect(.regular.interactive(), in: .circle)
        .padding(16)
        .opacity(open ? 1 : 0)
      }
      .foregroundStyle(.ink)
      .environment(\.colorScheme, .dark)
      .onAppear { withAnimation(motion) { open = true } }
      .accessibilityElement(children: .contain)
      .accessibilityAddTraits(.isModal)
      .accessibilityAction(.escape, close)
    }

    private var motion: Animation {
      reduceMotion ? .easeOut(duration: 0.2) : TupaTokens.Motion.trail
    }
    private func close() {
      withAnimation(motion) {
        (open, drag) = (false, .zero)
      } completion: {
        done()
      }
    }
    /// The whole photo, 16 points from the sides, with room for the credit below it.
    private func fit(in area: CGSize) -> CGRect {
      let width = max(1, photo.size.width)
      let height = max(1, photo.size.height)
      let scale = min((area.width - 32) / width, (area.height - 240) / height)
      let size = CGSize(width: max(1, width * scale), height: max(1, height * scale))
      return CGRect(
        x: (area.width - size.width) / 2, y: (area.height - size.height) / 2, width: size.width,
        height: size.height)
    }
  }
#endif
