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
  @Environment(AccountStore.self) private var account
  /// Trips whose photo search came back empty. They wait until the app opens again.
  @State private var tried: Set<String> = []

  /// How the person looks, once the server has it.
  private struct Look: Equatable {
    let face: String?
    let photo: String?
    let isSaved: Bool
  }

  func body(content: Content) -> some View {
    let look = Look(
      face: preferences[.face], photo: account.user?.photo, isSaved: !preferences.isWaiting)
    let bare =
      session.isDemo
      ? nil
      : trips.first {
        $0.photo == nil && $0.assetId == nil && !$0.drawn && !$0.destinations.isEmpty
          && !tried.contains($0.id)
      }
    content
      // The server brings a new look into the trips. This shows it at once.
      .onChange(of: look) { if look.isSaved { Task { await store.sync() } } }
      .task(id: bare?.id) {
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
