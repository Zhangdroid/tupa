import SwiftUI
import UniformTypeIdentifiers

@main
struct TupaTrip: App {
  var body: some Scene {
    WindowGroup { TripRoot() }
  }
}

private final class LibraryWriter: @unchecked Sendable {
  private let queue = DispatchQueue(label: "one.tupa.library", qos: .userInitiated)
  private var store: LocalStore?
  private var persisted = Set<String>()
  private let profileID = "00000000-0000-7000-8000-000000000001"

  func open() async throws -> (Profile, [Trip]) {
    try await withCheckedThrowingContinuation { continuation in
      queue.async { [self] in
        continuation.resume(with: Result { try readLibrary() })
      }
    }
  }

  private func readLibrary() throws -> (Profile, [Trip]) {
    let folder = try FileManager.default.url(
      for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
    let device = UserDefaults.standard.string(forKey: "writer") ?? UUID.v7().uuidString
    UserDefaults.standard.set(device, forKey: "writer")
    let database = try LocalStore(url: folder.appendingPathComponent("Trip.sqlite"), device: device)
    var files = try database.load()
    persisted = Set(files.keys)
    let decoder = JSONDecoder()
    let profile =
      try files.removeValue(forKey: profileID).map { try decoder.decode(Profile.self, from: $0) }
      ?? Profile()
    let trips = try files.values.map { try decoder.decode(Trip.self, from: $0) }
    store = database
    return (profile, trips)
  }

  func save(_ profile: Profile, _ trips: [Trip], failed: @escaping @MainActor () -> Void) {
    queue.async { [self] in
      do {
        guard let store else { throw LocalStore.Failure.database }
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        var documents = [profileID: try encoder.encode(profile)]
        for trip in trips { documents[trip.id.uuidString] = try encoder.encode(trip) }
        try store.save(documents, removing: persisted.subtracting(documents.keys))
        persisted = Set(documents.keys)
      } catch { DispatchQueue.main.async { failed() } }
    }
  }
}

private struct TripRoot: View {
  @ViewState private var profile = Profile()
  @ViewState private var trips: [Trip] = []
  @ViewState private var writer = LibraryWriter()
  @ViewState private var loaded = false
  @ViewState private var loading = false
  @ViewState private var failed = false
  @ViewState private var pending: Trip?
  @Environment(\.accessibilityReduceMotion) private var reduce
  #if DEBUG
    @ViewState private var scenario = "real"
    @ViewState private var version = UUID()
    @ViewState private var simulated: Date?
    @ViewState private var demoTrips: [Trip] = []
    @ViewState private var demoProfile = Profile(name: "Sam", onboarded: true)
  #endif

  @ViewBuilder private var real: some View {
    if !loaded {
      ProgressView()
    } else if !profile.onboarded {
      OnboardingView(profile: $profile)
    } else {
      TripNavigation(profile: $profile, trips: $trips)
    }
  }

  var body: some View {
    TimelineView(.periodic(from: .now, by: 60)) { tick in
      #if DEBUG
        Group {
          if scenario == "real" {
            real
          } else {
            TripNavigation(profile: $demoProfile, trips: $demoTrips)
          }
        }
        .id(version)
        .environment(\.tripNow, simulated ?? tick.date)
        .overlay {
          ScenarioHandle(active: scenario) { choice in
            let data = choice.snapshot(now: Date())
            demoTrips = data.trips
            demoProfile = Profile(name: "Sam", onboarded: true)
            simulated = data.clock
            scenario = choice.id
            version = UUID()
          }
        }
      #else
        real.environment(\.tripNow, tick.date)
      #endif
    }
    .animation(reduce ? nil : .smooth, value: profile.onboarded)
    .task { await load() }
    .onChange(of: profile) { save() }
    .onChange(of: trips) { save() }
    .alert("Your library could not be read or saved.", isPresented: $failed) {
      Button("Retry") { if loaded { save() } else { Task { await load() } } }
    }
    .onOpenURL { url in
      let access = url.startAccessingSecurityScopedResource()
      defer { if access { url.stopAccessingSecurityScopedResource() } }
      if let data = try? Data(contentsOf: url),
        let decoded = try? JSONDecoder().decode(Trip.self, from: data),
        decoded.end >= decoded.start,
        Set(decoded.travelers.map(\.id)).count == decoded.travelers.count
      {
        pending = decoded
      }
    }
    .alert(
      "Import a copy?",
      isPresented: Binding(get: { pending != nil && loaded }, set: { if !$0 { pending = nil } }),
      presenting: pending
    ) { trip in
      Button("Import") {
        var copy = trip
        copy.id = .v7()
        trips.append(copy)
      }
      Button("Cancel", role: .cancel) {}
    } message: { trip in
      Text(trip.title)
    }
  }
  private func load() async {
    guard !loaded, !loading else { return }
    loading = true
    defer { loading = false }
    do {
      (profile, trips) = try await writer.open()
      loaded = true
    } catch { failed = true }
  }
  private func save() {
    guard loaded else { return }
    writer.save(profile, trips) { failed = true }
  }
}

extension UTType {
  static let tupaTrip = UTType(exportedAs: "one.tupa.trip.document", conformingTo: .json)
}

extension Trip: Transferable {
  static var transferRepresentation: some TransferRepresentation {
    CodableRepresentation(contentType: .tupaTrip).suggestedFileName("Trip.tupatrip")
  }
}

struct ShareTripButton: View {
  let trip: Trip
  var body: some View {
    ShareLink(item: trip, preview: SharePreview(trip.title)) {
      Label("Share a copy", systemImage: "square.and.arrow.up")
    }
  }
}

private struct TripNavigation: View {
  @Binding var profile: Profile
  @Binding var trips: [Trip]
  @Namespace private var namespace
  @Environment(\.accessibilityReduceMotion) private var reduce
  var body: some View {
    NavigationStack {
      HomeView(profile: $profile, trips: $trips, namespace: namespace)
        .navigationDestination(for: UUID.self) { id in
          if let index = trips.firstIndex(where: { $0.id == id }) {
            let plan = PlanView(trip: $trips[index], profile: $profile)
            if reduce {
              plan
            } else {
              plan.navigationTransition(.zoom(sourceID: id, in: namespace))
            }
          }
        }
    }
  }
}
