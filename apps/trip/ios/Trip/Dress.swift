import SwiftUI
import TripCore
import TupaAccount
import TupaAppUI
import TupaRecords
import TupaWorld

/// A trip can come without a photo: an assistant wrote it, or the photos did not answer in time. It
/// gets one as soon as there is one, unless the person chose the drawing.
struct Dress: ViewModifier {
  let trips: [Trip]
  @Environment(Session.self) private var session
  @Environment(RecordStore.self) private var store
  /// Trips whose photo search came back empty. They wait until the app opens again.
  @State private var tried: Set<String> = []

  func body(content: Content) -> some View {
    let bare =
      session.isDemo
      ? nil
      : trips.first {
        $0.photo == nil && $0.assetId == nil && !$0.drawn && !$0.destinations.isEmpty
          && !tried.contains($0.id)
      }
    content.task(id: bare?.id) {
      guard let bare, let place = bare.destinations.first else { return }
      let photo = await session.world.photos(of: place.searchName).widest
      if Task.isCancelled { return }
      guard let photo, (try? store.dress(bare, in: photo)) != nil else {
        tried.insert(bare.id)
        return
      }
      session.world.use(photo)
    }
  }
}

/// Someone who changes the face or photo of their account looks like that in every trip too, one trip
/// after the other. Only their own devices write it, so nobody else has to look their account up.
struct FollowLook: ViewModifier {
  let trips: [Trip]
  @Environment(Session.self) private var session
  @Environment(RecordStore.self) private var store
  @Environment(AccountStore.self) private var account

  /// Which look each person of a trip last took over from their account, by the ID of their record.
  private static let place = "tupa.trip.looks"
  private var seen: [String: String] {
    UserDefaults.standard.dictionary(forKey: Self.place) as? [String: String] ?? [:]
  }

  private struct Worn: Equatable {
    let people: [Person]
    let look: String?
  }
  private struct Behind: Equatable {
    let person: String?
    let look: String?
  }

  func body(content: Content) -> some View {
    let own = session.isDemo ? nil : account.own
    let mine = trips.filter { $0.me?.member != nil && $0.me?.member == own?.member }
    let seen = seen
    let behind = own.flatMap { own in
      mine.first { trip in trip.me.map { $0.isBehind(own, seen: seen[$0.id]) } ?? false }
    }
    content
      .onChange(of: Worn(people: mine.compactMap(\.me), look: own?.id), initial: true) {
        guard let own else { return }
        var next = self.seen
        for me in mine.compactMap(\.me) where me.wears(own) { next[me.id] = own.id }
        if next != self.seen { UserDefaults.standard.set(next, forKey: Self.place) }
      }
      // Without a connection it waits for the next one.
      .task(id: Behind(person: store.state == .synced ? behind?.me?.id : nil, look: own?.id)) {
        guard store.state == .synced, let behind, let me = behind.me,
          let look = try? await account.latestLook(preferences), !Task.isCancelled,
          let latest = account.own(look), me.isBehind(latest, seen: self.seen[me.id])
        else { return }
        try? store.dress(
          me, emoji: latest.photo == nil ? latest.face : nil, file: latest.photo, in: behind)
      }
  }
}

extension Trip {
  /// What stands behind it. Nil is the drawing.
  var backdrop: Backdrop? {
    assetId.map { .file($0, zone: zoneId) } ?? photo.map(Backdrop.photo)
  }
}

extension TripDestination {
  /// Photo services know places best by their English name.
  var searchName: String {
    get async {
      guard let latitude, let longitude else { return name }
      return await PlaceSearch.englishName(latitude: latitude, longitude: longitude) ?? name
    }
  }
}
