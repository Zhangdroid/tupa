#if os(iOS)
  import SwiftUI
  import TupaMessages

  /// How a sentence comes in: word after word out of a blur, as if the eye were finding it.
  public struct Arrival {
    let shown: Bool
    let delay: Double
    /// Without `delay` and with `shown` from the start, the sentence is just there.
    public init(shown: Bool, delay: Double = 0) { (self.shown, self.delay) = (shown, delay) }
    /// How long one sentence takes. The next may begin then.
    public static let length = 0.58
  }

  /// A sentence with living things in it. The words in `b` are bold, and those in `go` also carry a
  /// dotted line, because they lead somewhere. `tag` draws what a tag without words stands for, and says
  /// what it reads as, or nil when it adds nothing to hear.
  public struct Sentence<Detail: View>: View {
    let words: [Messages.Word]
    let spoken: String
    let arrival: Arrival
    let leading: CGFloat?
    let detail: (String) -> Detail
    // It only scales in a view, not in a layout.
    @ScaledMetric(relativeTo: .body) private var gap = 6

    /// `leading` is the room between two lines. A short summary holds together with less of it.
    public init(
      _ pieces: [Messages.Piece], arrival: Arrival = .init(shown: true), leading: CGFloat? = nil,
      spoken: (String) -> String = { _ in "" },
      @ViewBuilder detail: @escaping (_ tag: String) -> Detail
    ) {
      words = Messages.words(pieces)
      (self.arrival, self.leading) = (arrival, leading)
      self.spoken = pieces.map {
        switch $0 {
        case .text(let text): text
        case .tag(let name, let text): text.isEmpty ? spoken(name) : text
        }
      }.joined()
      self.detail = detail
    }

    public var body: some View {
      Lines(space: gap, leading: leading ?? gap) {
        // A last sign, such as an emoji, never stands alone on a line.
        let held = words.last?.text.isEmpty == true ? words.count - 2 : -1
        ForEach(Array(words.enumerated()), id: \.offset) { index, word in
          Group {
            if word.text.isEmpty, let tag = word.tag {
              detail(tag)
            } else if word.tag == "b" || word.tag == "go" {
              Text(word.text).fontWeight(.bold).foregroundStyle(.ink)
                .underline(word.tag == "go", pattern: .dot, color: .ink.opacity(0.6))
            } else {
              Text(word.text)
            }
          }
          .fixedSize()
          .modifier(Focus(arrival: arrival, part: Double(index) / Double(max(1, words.count - 1))))
          .layoutValue(key: After.self, value: After.Value(space: word.space, breaks: word.breaks && index != held))
        }
      }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(spoken)
    }
  }

  private struct Focus: ViewModifier {
    let arrival: Arrival
    /// Where the word stands in the sentence, from 0 to 1.
    let part: Double
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    func body(content: Content) -> some View {
      let here = arrival.shown
      content
        .opacity(here ? 1 : 0)
        .blur(radius: here || reduceMotion ? 0 : 5)
        .offset(y: here || reduceMotion ? 0 : 3)
        .animation(
          .smooth(duration: 0.3).delay(arrival.delay + part * Arrival.length * 0.56), value: here)
    }
  }

  private struct After: LayoutValueKey {
    struct Value { var space = false, breaks = false }
    static let defaultValue = Value()
  }

  /// Sets words in lines on one baseline.
  private struct Lines: Layout {
    let space: CGFloat
    let leading: CGFloat

    private struct Line {
      var items: [(index: Int, x: CGFloat)] = []
      var (width, above, below) = (CGFloat.zero, CGFloat.zero, CGFloat.zero)
    }
    private func lines(_ views: Subviews, in width: CGFloat) -> [Line] {
      var result: [Line] = [Line()]
      var index = 0
      while index < views.count {
        // What belongs together moves to the next line together.
        var end = index
        while end + 1 < views.count, !views[end][After.self].breaks { end += 1 }
        let sizes = (index...end).map { views[$0].dimensions(in: .unspecified) }
        func gap(after index: Int) -> CGFloat { views[index][After.self].space ? space : 0 }
        let whole = sizes.reduce(0) { $0 + $1.width } + (index..<end).reduce(0) { $0 + gap(after: $1) }
        var line = result[result.count - 1]
        var x = line.width
        if let last = line.items.last {
          x += gap(after: last.index)
          // The width of the widest line comes back here, and adding it up in another order may give
          // a hair more.
          if x + whole > width + 0.5 {
            result.append(Line())
            (line, x) = (Line(), 0)
          }
        }
        for (offset, size) in sizes.enumerated() {
          line.items.append((index + offset, x))
          x += size.width + (index + offset < end ? gap(after: index + offset) : 0)
          let base = size[.firstTextBaseline]
          line.above = max(line.above, base)
          line.below = max(line.below, size.height - base)
        }
        line.width = x
        result[result.count - 1] = line
        index = end + 1
      }
      return result
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
      let lines = lines(subviews, in: proposal.width ?? .infinity)
      return CGSize(
        width: lines.map(\.width).max() ?? 0,
        height: lines.reduce(0) { $0 + $1.above + $1.below } + leading * CGFloat(lines.count - 1))
    }
    func placeSubviews(
      in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()
    ) {
      var y = bounds.minY
      for line in lines(subviews, in: bounds.width) {
        for item in line.items {
          let view = subviews[item.index]
          let base = view.dimensions(in: .unspecified)[.firstTextBaseline]
          view.place(
            at: CGPoint(x: bounds.minX + item.x, y: y + line.above - base), proposal: .unspecified)
        }
        y += line.above + line.below + leading
      }
    }
  }
#endif
