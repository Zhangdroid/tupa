import SwiftUI
import UniformTypeIdentifiers

@main
struct TupaTrip: App {
  @UIApplicationDelegateAdaptor(TupaAppDelegate.self) private var delegate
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
  @ViewState private var linkImport: LinkImport?
  @ViewState private var linkFailure: TupaLink.Failure?
  /// The title of a shared trip being joined, while it downloads.
  @ViewState private var joiningTitle: String?
  @ViewState private var joinFailed = false
  @ViewState private var openTrip: UUID?
  @Environment(\.accessibilityReduceMotion) private var reduce
  @Environment(\.scenePhase) private var phase
  #if DEBUG
    @ViewState private var scenario = "real"
    @ViewState private var version = UUID()
    @ViewState private var simulated: Date?
    @ViewState private var demoTrips: [Trip] = []
    @ViewState private var demoProfile = Profile(name: "Sam", onboarded: true)
  #endif

  #if DEBUG
    private func apply(_ choice: Scenario) {
      let data = choice.snapshot(now: Date())
      demoTrips = data.trips
      demoProfile = Profile(name: "Sam", emoji: "🐧", onboarded: true)
      simulated = data.clock
      scenario = choice.id
      version = UUID()
    }
  #endif

  @ViewBuilder private var real: some View {
    if !loaded {
      ProgressView()
    } else if !profile.onboarded {
      OnboardingView(profile: $profile)
    } else {
      TripNavigation(profile: $profile, trips: $trips, open: $openTrip)
    }
  }

  var body: some View {
    TimelineView(.periodic(from: .now, by: 60)) { tick in
      #if DEBUG
        Group {
          if scenario == "real" {
            real
          } else {
            TripNavigation(profile: $demoProfile, trips: $demoTrips, open: $openTrip)
          }
        }
        .id(version)
        .environment(\.tripNow, simulated ?? tick.date)
        .overlay {
          if UserDefaults.standard.string(forKey: "TupaScenario") == nil {
            ScenarioHandle(active: scenario) { choice in apply(choice) }
          }
        }
        .task {
          // Screenshot runs pass -TupaScenario <id> to open a scenario without the handle.
          if let id = UserDefaults.standard.string(forKey: "TupaScenario"),
            let choice = Scenario.all.first(where: { $0.id == id })
          {
            apply(choice)
          }
        }
      #else
        real.environment(\.tripNow, tick.date)
      #endif
    }
    .animation(reduce ? nil : .smooth, value: profile.onboarded)
    .task { await load() }
    .onChange(of: profile) { old, new in
      save()
      push(profile: new)
      follow(old, new)
    }
    .onChange(of: trips) { old, new in
      save()
      push(old, new)
    }
    .onChange(of: phase) { _, phase in
      if phase == .active && loaded { Task { await TripSync.shared.syncNow() } }
    }
    .alert("Your library could not be read or saved.", isPresented: $failed) {
      Button("Retry") { if loaded { save() } else { Task { await load() } } }
    }
    .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
      if let url = activity.webpageURL { open(link: url) }
    }
    .onOpenURL { url in
      if TupaLink.isImport(url) { return open(link: url) }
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
    .sheet(item: Binding(get: { loaded && profile.onboarded ? linkImport : nil }, set: { linkImport = $0 })) { item in
      LinkImportSheet(payload: item.payload, trips: $trips, profile: profile)
    }
    .overlay(alignment: .bottom) {
      if let title = joiningTitle {
        HStack(spacing: 10) {
          ProgressView()
          Group {
            if title.isEmpty { Text("Joining the trip…") } else { Text("Joining “\(title)”…") }
          }.font(.custom("Tupa-Strong", size: 15)).lineLimit(1)
        }
        .padding(.horizontal, 18).frame(minHeight: 48)
        .glassEffect(.regular, in: .capsule)
        .padding(.horizontal, 24).padding(.bottom, 12)
        .transition(reduce ? .opacity : .move(edge: .bottom).combined(with: .opacity))
        .accessibilityElement(children: .combine)
      }
    }
    .animation(reduce ? nil : .smooth(duration: 0.35), value: joiningTitle)
    .alert("Couldn’t join this trip yet.", isPresented: $joinFailed) {
      Button("OK", role: .cancel) {}
    } message: {
      Text("It will appear here once iCloud finishes syncing. Check your internet connection if it doesn’t.")
    }
    .alert(
      linkFailure == .newerVersion ? "Update Tupa to open this link." : "This link is damaged.",
      isPresented: Binding(get: { linkFailure != nil }, set: { if !$0 { linkFailure = nil } })
    ) {
      Button("OK", role: .cancel) {}
    } message: {
      Text(
        linkFailure == .newerVersion
          ? "It was made by a newer version of Tupa."
          : "Ask your assistant to make the link again.")
    }
  }
  private func open(link url: URL) {
    guard TupaLink.isImport(url) else { return }
    do {
      linkImport = LinkImport(payload: try TupaLink.decode(url))
    } catch let failure as TupaLink.Failure {
      linkFailure = failure
    } catch {
      linkFailure = .damaged
    }
  }
  private func load() async {
    guard !loaded, !loading else { return }
    loading = true
    defer { loading = false }
    do {
      (profile, trips) = try await writer.open()
      loaded = true
    } catch {
      failed = true
      return
    }
    await TripSync.shared.start { incoming in
      Task { @MainActor in receive(incoming) }
    }
    resendAll()
  }

  // MARK: iCloud

  private static let encoder: JSONEncoder = {
    let encoder = JSONEncoder()
    encoder.outputFormatting = .sortedKeys
    return encoder
  }()

  private func push(profile: Profile) {
    guard loaded, profile.onboarded, let json = try? Self.encoder.encode(profile) else { return }
    Task { await TripSync.shared.push(zone: TripSync.profileZone, json: json) }
  }

  private func push(_ old: [Trip], _ new: [Trip]) {
    guard loaded else { return }
    let before = Dictionary(old.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
    let changed = new.filter { before[$0.id] != $0 }.compactMap { trip in
      (try? Self.encoder.encode(trip)).map { (trip.id.uuidString, $0) }
    }
    let kept = Set(new.map(\.id))
    let removed = old.filter { !kept.contains($0.id) }.map(\.id.uuidString)
    guard !changed.isEmpty || !removed.isEmpty else { return }
    Task {
      for (zone, json) in changed { await TripSync.shared.push(zone: zone, json: json) }
      for zone in removed { await TripSync.shared.remove(zone: zone) }
    }
  }

  /// Keeps the person's own traveler in every trip looking like their profile.
  private func follow(_ old: Profile, _ new: Profile) {
    guard loaded, old.onboarded, new.onboarded,
      old.name != new.name || old.emoji != new.emoji || old.photo != new.photo
    else { return }
    let name = old.name.trimmingCharacters(in: .whitespaces)
    guard !name.isEmpty else { return }
    var next = trips
    for t in next.indices {
      for p in next[t].travelers.indices
      where next[t].travelers[p].name.localizedCaseInsensitiveCompare(name) == .orderedSame {
        next[t].travelers[p].name = new.name
        next[t].travelers[p].emoji = new.emoji
        next[t].travelers[p].photo = new.photo
        next[t].travelers[p].photoFile = new.photo == nil ? nil : next[t].travelers[p].photoFile
      }
    }
    if next != trips { trips = next }
  }

  private func resendAll() {
    push(profile: profile)
    push([], trips)
  }

  private func receive(_ incoming: TripSync.Incoming) {
    if incoming.resend { resendAll() }
    if let title = incoming.joining { joiningTitle = title }
    if incoming.joinFailed {
      joiningTitle = nil
      joinFailed = true
    }
    let decoder = JSONDecoder()
    var next = trips
    for zone in incoming.gone {
      next.removeAll { $0.id.uuidString == zone }
    }
    for (zone, data) in incoming.documents {
      if zone == TripSync.profileZone {
        if let remote = try? decoder.decode(Profile.self, from: data), remote != profile {
          profile = remote
        }
        continue
      }
      guard var trip = try? decoder.decode(Trip.self, from: data), trip.id.uuidString == zone
      else { continue }
      if incoming.joined.contains(zone), !profile.name.isEmpty,
        !trip.travelers.contains(where: {
          $0.name.localizedCaseInsensitiveCompare(profile.name) == .orderedSame
        })
      {
        trip.travelers.append(
          Traveler(name: profile.name, emoji: profile.emoji, photo: profile.photo))
      }
      if let index = next.firstIndex(where: { $0.id == trip.id }) {
        if next[index] != trip { next[index] = trip }
      } else {
        next.append(trip)
      }
    }
    if next != trips { trips = next }
    if let zone = incoming.joined.first, let id = UUID(uuidString: zone) {
      joiningTitle = nil
      openTrip = id
    }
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
  /// A trip to open, as one that was just joined.
  @Binding var open: UUID?
  @Namespace private var namespace
  @Environment(\.accessibilityReduceMotion) private var reduce
  @State private var path: [UUID] = []
  var body: some View {
    NavigationStack(path: $path) {
      HomeView(profile: $profile, trips: $trips, namespace: namespace)
        #if DEBUG
          .task {
            if UserDefaults.standard.bool(forKey: "TupaOpenTrip"), let first = trips.first {
              path = [first.id]
            }
          }
        #endif
        .onChange(of: open, initial: true) { _, id in
          guard let id, trips.contains(where: { $0.id == id }) else { return }
          path = [id]
          open = nil
        }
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
