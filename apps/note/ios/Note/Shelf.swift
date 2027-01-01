import NoteCore
import SwiftUI
import TupaAppUI
import TupaRecords
import TupaTime
import TupaUI
import TupaWorld

/// All notes and what lies in them, read once for every screen. It also knows which screens are open.
@MainActor @Observable final class Shelf {
  private(set) var library = Library()
  /// The notes that are open, the last one on top.
  var open: [Desk] = []
  /// A photo that fills the screen.
  var photo: Thing?
  @ObservationIgnored let store: RecordStore
  @ObservationIgnored let session: AppSession
  @ObservationIgnored let toasts: Toasts
  @ObservationIgnored let photos: PhotoHost
  @ObservationIgnored private var previews: [String: (content: String, lines: [Line])] = [:]
  @ObservationIgnored private var isRescuing = false

  init(_ store: RecordStore, _ session: AppSession, _ toasts: Toasts, _ photos: PhotoHost) {
    (self.store, self.session, self.toasts, self.photos) = (store, session, toasts, photos)
    read()
  }

  func read() {
    library = Library(store.records, before: library)
    for desk in open { desk.follow() }
  }
  func note(_ id: String?) -> Note? { id.flatMap { id in library.notes.first { $0.id == id } } }
  func lines(of note: Note) -> [Line] {
    if let known = previews[note.id], known.content == note.content { return known.lines }
    let lines = Page(note.content).lines
    previews[note.id] = (note.content, lines)
    return lines
  }

  // MARK: Going places

  func show(_ note: Note) {
    if open.last?.id != note.id { open.append(Desk(self, note.id)) }
  }
  @discardableResult func write() -> Desk {
    let desk = Desk(self, nil)
    open.append(desk)
    return desk
  }
  /// Whether something happens when someone taps this record.
  func canOpen(_ ref: Ref) -> Bool {
    guard let thing = library.things[ref.id] else { return false }
    return thing.kind == .note || thing.kind == .photo || address(of: thing) != nil
  }
  func go(to ref: Ref) {
    guard let thing = library.things[ref.id] else { return }
    if let note = note(ref.id) { return show(note) }
    if thing.kind == .photo, thing.file != nil { return photo = thing }
    if let address = address(of: thing) { UIApplication.shared.open(address) }
  }
  /// The page of a record on the server of this person. Examples have none.
  private func address(of thing: Thing) -> URL? {
    guard !session.isDemo, let origin = session.account.server?.origin else { return nil }
    let id = thing.id.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? thing.id
    if let trip = library.trips.first(where: { $0.zoneId == thing.ref.zoneId }) {
      return URL(string: "\(origin)/trip/\(trip.id)" + (thing.kind == .trip ? "" : "?view=plan"))
    }
    let path =
      switch thing.ref.type {
      case tripType: "trip/\(id)"
      case photoType, "tupa.video": "photos/\(id)"
      case "tupa.book": "book/\(id)"
      case "tupa.bookmark": "clip/\(id)"
      case "tupa.person": "people/\(id)"
      case "tupa.task": "todo/"
      default: "data?kind=\(thing.ref.type)"
      }
    return URL(string: "\(origin)/\(path)")
  }

  // MARK: Changes

  /// Says so when something could not be kept.
  func attempt(_ act: () throws -> Void) {
    do { try act() } catch { toasts.show(t("common.saveFailed")) }
  }
  func star(_ note: Note) { attempt { try store.setStar(note.id, !note.star) } }
  func remove(_ note: Note) {
    attempt {
      try store.removeNote(note.id)
      toasts.show(t("common.deleted"), undoLabel: t("common.undo")) { [self] in
        attempt { try store.restoreNote(note.id) }
      }
    }
  }
  /// A photo from this device, as one of the person's photos.
  func addPhoto(_ data: Data) async throws -> Ref {
    let picture = await Task.detached { OwnPicture(data) }.value
    guard let picture else { throw CocoaError(.fileReadCorruptFile) }
    return try store.addPhoto(
      picture.file,
      ["width": .int(picture.width), "height": .int(picture.height), "color": .string(picture.color)])
  }

  // MARK: What another device could lose

  private var keptFile: URL? { session.folder?.appending(path: "notes-unsent.json") }
  private var kept: [String: Draft] {
    get {
      keptFile.flatMap { try? Data(contentsOf: $0) }
        .flatMap { try? JSONDecoder().decode([String: Draft].self, from: $0) } ?? [:]
    }
    set {
      guard let keptFile else { return }
      if newValue.isEmpty {
        try? FileManager.default.removeItem(at: keptFile)
      } else {
        try? JSONEncoder().encode(newValue).write(to: keptFile, options: .atomic)
      }
    }
  }
  /// Remembers what was just written, until it is certain that it arrived.
  func keep(_ id: String, _ draft: Draft) { kept[id] = draft }
  /// Looks after the words of this device each time that everything is sent.
  func lookAfter() async {
    guard store.state == .synced, store.pending == 0, !isRescuing else { return }
    let mine = kept
    guard !mine.isEmpty else { return }
    isRescuing = true
    defer { isRescuing = false }
    kept = [:]
    do {
      let made = try await rescue(store, mine) { [self] id, content in
        try await history(of: id) { !$0.contains { $0.draft.content == content } }
          .contains { $0.draft.content == content }
      }
      if made > 0 { toasts.show(t("note.both")) }
    } catch {
      kept = mine.merging(kept) { $1 }
    }
  }
  /// What a note said before, the newest first. It goes on for as long as `more` wants it.
  func history(of id: String, more: ([Version]) -> Bool) async throws -> [Version] {
    struct Part: Decodable {
      struct Item: Decodable {
        let seq: Int
        let record: Record
      }
      let items: [Item]
    }
    guard !session.isDemo, let zone = store.home else { return [] }
    var all: [Version] = []
    while true {
      let data = try await session.account.data(
        "records/\(id)/history?offset=\(all.count)", zone: zone)
      let part = try JSONDecoder().decode(Part.self, from: data)
      all += part.items.compactMap { item in
        let time = Double(item.record.updatedAt.prefix(13)) ?? 0
        return Note(item.record).map {
          Version(id: item.seq, time: Date(timeIntervalSince1970: time / 1000), draft: $0.draft)
        } ?? Version(id: item.seq, time: .distantPast, draft: Draft())
      }
      if part.items.count < 25 || !more(all) { return all }
    }
  }
}

extension ThingKind {
  var icon: TupaIcon {
    switch self {
    case .trip: .suitcase
    case .photo: .photo
    case .video: .film
    case .audio: .music
    case .document: .receipt
    case .note: .notebook
    case .book: .books
    case .bookmark: .spark
    case .plan: .calendar
    case .task: .check
    case .reminder: .clock
    case .place: .pin
    case .person: .person
    case .organization: .key
    case .expense: .coin
    case .email: .letter
    case .workout: .kettlebell
    case .collection: .list
    case .other: .parcel
    }
  }
}

extension Thing {
  var picture: Backdrop? {
    if kind == .photo { return file.map { .file($0, zone: ref.zoneId) } }
    return trip?.picture
  }
}
extension Trip {
  var picture: Backdrop? {
    if let file { return .file(file, zone: zoneId) }
    guard let photo, let data = try? JSONEncoder().encode(photo) else { return nil }
    return (try? JSONDecoder().decode(WorldPhoto.self, from: data)).map(Backdrop.photo)
  }
}

/// Everything behind the sign-in.
struct Screens: View {
  @Environment(RecordStore.self) private var store
  @Environment(AppSession.self) private var session
  @Environment(Toasts.self) private var toasts
  @Environment(PhotoHost.self) private var photos
  @State private var shelf: Shelf?
  var body: some View {
    ZStack {
      if let shelf { Stack(shelf: shelf).environment(shelf).id(ObjectIdentifier(shelf)) }
    }
    .onChange(of: ObjectIdentifier(store), initial: true) {
      shelf = Shelf(store, session, toasts, photos)
    }
    .onChange(of: store.records) { shelf?.read() }
    .task(id: "\(store.state) \(store.pending)") { await shelf?.lookAfter() }
  }
}

private struct Stack: View {
  @Bindable var shelf: Shelf
  var body: some View {
    NavigationStack(path: $shelf.open) {
      HomeScreen()
        .toolbarVisibility(.hidden, for: .navigationBar)
        .navigationDestination(for: Desk.self) { NotePage(desk: $0) }
        .containerBackground(.clear, for: .navigation)
    }
    .fullScreenCover(item: $shelf.photo) { PhotoPage(thing: $0) }
  }
}
