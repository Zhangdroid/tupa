import NoteCore
import SwiftUI
import TupaAppUI
import TupaTokens
import TupaUI

/// The words that someone looks for stand on a light ground.
private func marked(_ words: String, _ q: String) -> AttributedString {
  var text = AttributedString(words)
  for part in parts(of: q) {
    var place = text.startIndex
    while place < text.endIndex,
      let found = text[place...].range(
        of: part, options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive])
    {
      text[found].backgroundColor = .lit.opacity(0.35)
      text[found].foregroundColor = .ink
      place = found.upperBound
    }
  }
  return text
}

extension Shelf {
  fileprivate func name(_ ref: Ref, _ before: String) -> String {
    let now = library.things[ref.id].map(words.name) ?? ""
    return now.isEmpty ? before : now
  }
  fileprivate func plain(_ line: Line) -> String {
    if case .card(let ref) = line.kind { return name(ref, line.words) }
    if case .table(let table) = line.kind {
      return table.rows.joined().joined().map(\.text).joined(separator: " ")
    }
    return line.runs.map { run in run.record.map { name($0, run.text) } ?? run.text }.joined()
  }
  /// What someone hears who cannot see the first lines.
  fileprivate func beginning(of note: Note) -> String {
    lines(of: note).filter { $0.kind != .rule && !$0.isEmpty }.prefix(4).map(plain)
      .joined(separator: ", ")
  }
}

/// The first lines of a note, written small as they stand in it.
struct Preview: View {
  let lines: [Line]
  /// The record whose picture stands beside the words already.
  var without: String?
  /// What someone looks for. The first line with it stands on top.
  var q = ""
  var most = 7
  @Environment(Shelf.self) private var shelf

  private func name(_ ref: Ref, _ before: String) -> String { shelf.name(ref, before) }
  private func plain(_ line: Line) -> String { shelf.plain(line) }
  private var shown: [(index: Int, line: Line)] {
    var some = lines.enumerated().filter { _, line in
      if case .card(let ref) = line.kind { return ref.id != without }
      return line.kind != .rule && !line.isEmpty
    }
    .map { (index: $0.offset, line: $0.element) }
    if !q.isEmpty,
      let first = some.firstIndex(where: { one in
        parts(of: q).contains { plain(one.line).localizedStandardContains($0) }
      }), first > 0
    {
      some.removeFirst(first)
    }
    return Array(some.prefix(most))
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      ForEach(shown, id: \.index) { row($0.line) }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private func text(_ runs: [Run]) -> Text {
    runs.reduce(Text(verbatim: "")) { all, run in
      var words = marked(run.record.map { name($0, run.text) } ?? run.text, q)
      if run.style.contains(.strike) { words.strikethroughStyle = .single }
      let isStrong = run.record != nil || run.style.contains(.bold)
      return Text("\(all)\(Text(words).fontWeight(isStrong ? .semibold : nil))")
    }
  }
  @ViewBuilder private func row(_ line: Line) -> some View {
    switch line.kind {
    case .heading, .title: text(line.runs).fontWeight(.semibold).foregroundStyle(.ink)
    case .card(let ref):
      sign(text([Run(line.words, .bold, record: ref)])) {
        TupaIconView(ThingKind(type: ref.type).icon).frame(width: 18, height: 18)
      }
    case .point: sign(text(line.runs)) { Circle().frame(width: 5, height: 5) }
    case .number(let number): sign(text(line.runs)) { Text(verbatim: "\(number).").fixedSize() }
    case .task(let done):
      sign(text(line.runs).foregroundStyle(done ? .muted : .ink)) {
        if done {
          TupaIconView(.check).frame(width: 16, height: 16)
        } else {
          RoundedRectangle(cornerRadius: 5, style: .continuous)
            .strokeBorder(Color(TupaTokens.ColorValue.outline), lineWidth: 1.5)
            .frame(width: 15, height: 15)
        }
      }
    case .table(let table):
      ForEach(Array(table.rows.prefix(3).enumerated()), id: \.offset) { index, cells in
        HStack(spacing: 10) {
          ForEach(Array(cells.prefix(3).enumerated()), id: \.offset) { _, cell in
            text(cell).fontWeight(index == 0 ? .semibold : nil).lineLimit(1)
              .frame(maxWidth: .infinity, alignment: .leading)
          }
        }
      }
    case .code: text(line.runs).font(.system(size: 14, design: .monospaced))
    default: text(line.runs)
    }
  }
  private func sign(_ words: some View, @ViewBuilder icon: () -> some View) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 8) {
      icon().frame(width: 18).alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 5 }
      words
    }
  }
}

/// A note as a sheet of paper on the wall, with its picture at the end.
struct Tile: View {
  let note: Note
  var q = ""
  @Environment(Shelf.self) private var shelf

  private var thing: Thing? {
    note.refs.lazy.compactMap { shelf.library.things[$0.id] }
      .first { $0.trip != nil || $0.picture != nil }
  }

  var body: some View {
    let thing = thing
    Button { shelf.show(note) } label: {
      HStack(spacing: 0) {
        VStack(alignment: .leading, spacing: 5) {
          if note.named {
            Text(marked(note.title, q)).font(tupaFont(18, .bold)).lineLimit(2)
              .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
          }
          // All tiles have one height, and the whole note opens with a tap.
          Color.clear.overlay(alignment: .top) {
            Preview(lines: shelf.lines(of: note), without: thing?.id, q: q)
              .font(tupaFont(note.named ? 15 : 17, relativeTo: note.named ? .subheadline : .body))
              .foregroundStyle(note.named ? .muted : .ink)
              .fixedSize(horizontal: false, vertical: true)
          }
          .clipped()
          .mask {
            VStack(spacing: 0) {
              Color.black
              LinearGradient(
                stops: [
                  .init(color: .black, location: 0), .init(color: .black.opacity(0.25), location: 0.5),
                  .init(color: .clear, location: 0.85),
                ], startPoint: .top, endPoint: .bottom
              )
              .frame(height: 32)
            }
          }
          HStack(spacing: 10) {
            if note.star { Star(isFilled: true).frame(width: 16, height: 16) }
            Text(words.when(note.date)).foregroundStyle(.muted)
            if note.open > 0 {
              Text(t("note.open", ["count": note.open])).fontWeight(.semibold)
            }
          }
          .font(tupaFont(14, relativeTo: .footnote)).lineLimit(1)
        }
        .padding(.horizontal, 18).padding(.top, 16).padding(.bottom, 13)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        if let thing {
          Group {
            if let trip = thing.trip {
              PhotoPicture(trip.picture) { SceneCover(trip.scene.isEmpty ? "arch" : trip.scene, .tall) }
            } else {
              PhotoPicture(thing.picture) { TupaIconView(.photo).frame(width: 28, height: 28) }
            }
          }
          .frame(width: 104)
        }
      }
      .frame(height: height)
      .paper()
    }
    .buttonStyle(CardButton())
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(
      [
        note.named ? note.title : nil, shelf.beginning(of: note), words.when(note.date),
        note.open > 0 ? t("note.open", ["count": note.open]) : nil,
      ]
      .compactMap { $0?.isEmpty == false ? $0 : nil }.joined(separator: ", "))
    .accessibilityAddTraits(.isButton)
  }
  @ScaledMetric(relativeTo: .body) private var height = 144.0
}
