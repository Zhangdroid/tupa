// Only in a build that scripts/verify/speed-phone.mjs makes, never in one that people get.
#if TUPA_MEASURE
  import QuartzCore
  import SwiftUI

  /// A page to scroll, and how the app gets there.
  public struct MeasuredPage {
    let name: String
    let open: @MainActor () -> Void
    public init(_ name: String, open: @escaping @MainActor () -> Void) {
      self.name = name
      self.open = open
    }
  }

  extension View {
    /// Opens each page after the start, scrolls it and writes down what every frame took.
    public func measured(_ pages: [MeasuredPage]) -> some View {
      task { await Measure.shared.run(pages) }
    }
  }

  @MainActor private final class Measure: NSObject {
    static let shared = Measure()
    private typealias Frame = (time: Double, busy: Double)
    private var frames: [Frame] = []
    /// How many of them came while the page moved.
    private var moving = 0
    private var view: UIScrollView?
    private var began = 0.0
    private var length = 0.0
    private var finished: CheckedContinuation<Void, Never>?
    /// Since when the main thread has something to do, and how long it was busy in this frame.
    private var woke = 0.0
    private var busy = 0.0

    func run(_ pages: [MeasuredPage]) async {
      UIApplication.shared.isIdleTimerDisabled = true
      watchMainThread()
      for page in pages {
        page.open()
        // Entrances play once, and photos arrive.
        try? await Task.sleep(for: .seconds(9))
        await scroll(page.name)
      }
      print("MEASURE done")
    }

    private func watchMainThread() {
      let observer = CFRunLoopObserverCreateWithHandler(
        nil, CFRunLoopActivity([.afterWaiting, .beforeWaiting]).rawValue, true, 0
      ) { _, activity in
        MainActor.assumeIsolated {
          let now = CACurrentMediaTime()
          let measure = Measure.shared
          if activity == .afterWaiting {
            measure.woke = now
          } else if measure.woke > 0 {
            measure.busy += now - measure.woke
            measure.woke = 0
          }
        }
      }
      CFRunLoopAddObserver(CFRunLoopGetMain(), observer, .commonModes)
    }

    private func scroll(_ name: String) async {
      func all(_ view: UIView) -> [UIScrollView] {
        ((view as? UIScrollView).map { [$0] } ?? []) + view.subviews.flatMap(all)
      }
      let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        .flatMap(\.windows)
      // The page on top is the last one that is higher than the screen.
      view = windows.flatMap(all).filter { $0.contentSize.height > $0.bounds.height + 200 }.last
      guard let view else {
        print("MEASURE {\"page\":\"\(name)\",\"missing\":true}")
        return
      }
      let screen = view.window?.windowScene?.screen.maximumFramesPerSecond ?? 60
      length = way(view) / 900
      frames = []
      moving = 0
      began = CACurrentMediaTime()
      let link = CADisplayLink(target: self, selector: #selector(tick))
      let most = Float(screen)
      link.preferredFrameRateRange = .init(minimum: most, maximum: most, preferred: most)
      link.add(to: .main, forMode: .common)
      await withCheckedContinuation { finished = $0 }
      link.invalidate()
      report(name, screen)
    }

    private func way(_ view: UIScrollView) -> Double {
      let inset = view.adjustedContentInset
      return max(1, view.contentSize.height + inset.bottom + inset.top - view.bounds.height)
    }

    /// Goes down and up twice at 900 points in a second.
    @objc private func tick(_ link: CADisplayLink) {
      guard let view else { return }
      let now = CACurrentMediaTime()
      if woke > 0 {
        busy += now - woke
        woke = now
      }
      frames.append((link.timestamp, busy))
      busy = 0
      let time = now - began
      // What was put off while it moved comes now, and is a stall if it takes long.
      if time > 4 * length {
        if moving == 0 {
          moving = frames.count
          view.contentOffset.y = -view.adjustedContentInset.top
        }
        if time > 4 * length + 3 {
          finished?.resume()
          finished = nil
        }
        return
      }
      let part = (time / length).truncatingRemainder(dividingBy: 2)
      view.contentOffset.y =
        -view.adjustedContentInset.top + way(view) * (part < 1 ? part : 2 - part)
    }

    private func report(_ name: String, _ screen: Int) {
      let steps = zip(frames.dropFirst(), frames).map { $0.time - $1.time }
      guard moving > 20, steps.count > moving else { return }
      let rest = steps[moving...].max() ?? 0
      let whole = frames[moving - 1].time - frames[0].time
      let due = 1 / Double(screen)
      let late = steps[..<(moving - 1)].reduce(0) { $0 + max(0, $1 - due * 1.2) }
      let work = frames[..<moving].map(\.busy).sorted()
      func at(_ share: Double) -> Double { work[Int(Double(work.count - 1) * share)] * 1000 }
      let values: [(String, Double)] = [
        ("screen", Double(screen)), ("fps", Double(moving - 1) / whole),
        ("late", late / whole * 1000), ("p50", at(0.5)), ("p99", at(0.99)),
        ("rest", rest * 1000),
      ]
      let written = values.map { "\"\($0)\":\(($1 * 10).rounded() / 10)" }.joined(separator: ",")
      print("MEASURE {\"page\":\"\(name)\",\(written)}")
    }
  }
#endif
