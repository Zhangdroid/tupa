import NoteCore
import PhotosUI
import SwiftUI
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI

/// One note. The whole screen is paper, and the bars lie on it as glass.
struct NotePage: View {
  let desk: Desk
  @Environment(Shelf.self) private var shelf
  @Environment(\.dismiss) private var dismiss
  @Environment(\.scenePhase) private var phase
  @State private var picked: [PhotosPickerItem] = []
  /// Between the bar on top and the keyboard.
  @State private var height: CGFloat = 0

  var body: some View {
    @Bindable var desk = desk
    ZStack {
      if desk.isGone {
        EmptyNote(t("note.missing"), action: t("common.back")) { dismiss() }.padding(20)
      } else {
        GeometryReader { area in
          PaperView(desk: desk, room: area.safeAreaInsets).ignoresSafeArea()
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
          if desk.place.isWriting { WritingBar(desk: desk, height: height).transition(.opacity) }
        }
      }
    }
    .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height = $0 }
    .animation(.easeOut(duration: 0.18), value: desk.place.isWriting)
    // Also in the corners beside the keyboard.
    .background { Color.page.ignoresSafeArea() }
    .toolbarTitleDisplayMode(.inline)
    .navigationBarBackButtonHidden()
    .toolbar { bar }
    .photosPicker(
      isPresented: $desk.isPicking, selection: $picked, maxSelectionCount: 20, matching: .images)
    .onChange(of: picked) {
      let some = picked
      picked = []
      if !some.isEmpty { Task { await add(some) } }
    }
    .alert(t("link.name"), isPresented: Binding { desk.address != nil } set: { if !$0 { desk.leaveLink() } }) {
      TextField(t("link.address"), text: Binding { desk.address?.text ?? "" } set: { desk.address?.text = $0 })
        .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
      Button(t("common.cancel"), role: .cancel) {}
      Button(t("link.set")) { desk.keepLink() }
        .disabled(address(from: desk.address?.text ?? "") == nil)
    }
    .sheet(item: $desk.panel) { panel in
      Group {
        switch panel {
        case .things: ThingsSheet { desk.choose($0) }
        case .send: SendSheet(draft: desk.draft, title: desk.note?.title ?? "")
        case .versions: VersionsSheet(desk: desk)
        }
      }
      .environment(shelf)
    }
    .onAppear {
      // A new note is there to be written.
      if desk.id == nil, desk.draft.isBlank { desk.paper.becomeFirstResponder() }
    }
    .onDisappear { desk.save() }
    .onChange(of: phase) { if phase != .active { desk.save() } }
  }

  private func add(_ some: [PhotosPickerItem]) async {
    var images: [Data] = []
    for one in some {
      if let data = try? await one.loadTransferable(type: Data.self) { images.append(data) }
    }
    if images.isEmpty { shelf.toasts.show(t("photo.unreadable")) } else { desk.addPictures(images) }
  }

  @ToolbarContentBuilder private var bar: some ToolbarContent {
    ToolbarItem(placement: .topBarLeading) {
      Button { dismiss() } label: { IconLabel.back(t("common.back")) }
    }
    if desk.place.isWriting || desk.place.isNaming {
      if desk.place.canUndo {
        ToolbarItem(placement: .topBarTrailing) {
          Button(t("common.undo")) { desk.paper.undoLast() }.font(tupaFont(16, .semibold))
        }
        ToolbarSpacer(.fixed, placement: .topBarTrailing)
      }
      ToolbarItem(placement: .topBarTrailing) {
        Button(t("common.done")) { desk.rest() }.font(tupaFont(16, .semibold))
      }
    } else if let note = desk.note {
      ToolbarItemGroup(placement: .topBarTrailing) {
        Button { desk.save(); desk.panel = .send } label: { IconLabel(t("send.title"), .share, size: 24) }
        Button { shelf.star(note) } label: {
          Star(isFilled: note.star).frame(width: 24, height: 24)
            .accessibilityElement().accessibilityLabel(t("note.star"))
        }
        .accessibilityAddTraits(note.star ? .isSelected : [])
        Button {
          desk.save()
          shelf.remove(note)
          dismiss()
        } label: { IconLabel(t("common.delete"), .trash, size: 24) }
      }
    }
  }
}

/// The star of Tupa, filled once the note stays on top.
struct Star: View {
  let isFilled: Bool
  private nonisolated struct Outline: Shape {
    func path(in rect: CGRect) -> Path {
      let points: [(Double, Double)] = [
        (12, 4), (14.4, 9), (20, 9.7), (15.9, 13.5), (17, 19), (12, 16.2), (7, 19), (8.1, 13.5),
        (4, 9.7), (9.6, 9),
      ]
      return Path {
        $0.addLines(
          points.map { CGPoint(x: $0.0 / 24 * rect.width, y: $0.1 / 24 * rect.height) })
        $0.closeSubpath()
      }
    }
  }
  var body: some View {
    TupaIconView(.star).background { Outline().opacity(isFilled ? 1 : 0) }
  }
}

private struct PaperView: UIViewRepresentable {
  let desk: Desk
  let room: EdgeInsets
  func makeUIView(context: Context) -> Holder { Holder(desk.paper) }
  func updateUIView(_ holder: Holder, context: Context) {
    holder.paper.room = UIEdgeInsets(top: room.top + 8, left: 0, bottom: room.bottom, right: 0)
  }

  /// Lets VoiceOver reach what lies on the paper.
  final class Holder: UIView {
    let paper: Paper
    init(_ paper: Paper) {
      self.paper = paper
      super.init(frame: .zero)
      paper.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      addSubview(paper)
    }
    required init?(coder: NSCoder) { fatalError() }
    override var accessibilityElements: [Any]? {
      get { paper.parts }
      set {}
    }
  }
}

/// What stands under the words: the notes that this one is in, and how old it is.
struct Below: View {
  let desk: Desk
  @Environment(Shelf.self) private var shelf
  var body: some View {
    VStack(alignment: .leading, spacing: 26) {
      if let note = desk.note {
        let others = mentions(shelf.library.notes, of: note.id)
        if !others.isEmpty {
          VStack(alignment: .leading, spacing: 2) {
            Text(t("note.mentioned")).font(tupaFont(15, .semibold, relativeTo: .subheadline))
              .foregroundStyle(.muted).accessibilityAddTraits(.isHeader)
            ForEach(others.prefix(8)) { other in
              Button { shelf.show(other) } label: {
                HStack(spacing: 12) {
                  TupaIconView(.notebook).frame(width: 22, height: 22)
                  Text(other.title).font(tupaFont(17, .semibold)).lineLimit(2)
                    .multilineTextAlignment(.leading)
                }
                .frame(minHeight: 48)
              }
              .buttonStyle(RowButton())
            }
          }
        }
        Button { desk.save(); desk.panel = .versions } label: {
          HStack(spacing: 6) {
            Text(t("note.changed", ["when": words.when(note.date)]))
            TupaIconView(.clock).frame(width: 18, height: 18)
          }
          .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
          .frame(minHeight: 44).contentShape(.rect)
        }
        .buttonStyle(.plain).accessibilityHint(t("versions.title"))
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .font(.tupa).foregroundStyle(.ink)
  }
}
