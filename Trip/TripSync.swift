import CloudKit
import CryptoKit
import Foundation
import SwiftUI

/// Keeps the library in the person's iCloud. Each trip is one zone, named by the trip's
/// id. It holds the record "trip", whose `json` field is encrypted end to end, and a
/// record "file-<sha256>" for each photo, holding it as an asset. Trips of the person's
/// own live in the private database; trips others shared live in the shared database.
/// The profile is the private zone "profile". Edits merge three ways, against the last
/// version this device and iCloud agreed on. The local store stays the source of truth
/// for the UI; this only moves documents in and out of it.
actor TripSync: CKSyncEngineDelegate {
  static let shared = TripSync(containerID: "iCloud.one.tupa")
  static let recordType = "TupaRecord"
  static let profileZone = "profile"
  private static let jsonField = "json"
  private static let fileField = "file"

  /// What reached this device: whole documents by zone, and zones that are gone.
  struct Incoming: Sendable {
    var documents: [String: Data] = [:]
    var gone: [String] = []
    /// iCloud forgot what it had from this device, as after switching accounts.
    var resend = false
    /// Trips the person just joined.
    var joined: [String] = []
    /// The title of a trip being joined from a link, shown while it downloads.
    var joining: String?
    /// Joining from a link did not work.
    var joinFailed = false
  }

  enum Failure: Error { case notStarted, noShare }

  let container: CKContainer
  private let folder: URL
  private var receive: (@Sendable (Incoming) -> Void)?
  private var privateEngine: CKSyncEngine?
  private var sharedEngine: CKSyncEngine?
  /// The last version of each document that this device and iCloud agreed on.
  private var base: [String: Data]
  /// Documents with edits iCloud does not have yet.
  private var outbox: [String: Data]
  /// Zones known on the server, with their owners; the person's own use
  /// `CKCurrentUserDefaultName`.
  private var owners: [String: String]
  /// Archived system fields, by "zone/record".
  private var fields: [String: Data]
  /// Photos iCloud has, as "zone/sha".
  private var uploaded: Set<String>
  private var joining: Set<String> = []
  /// What arrived before the app started listening, as when a link opens the app.
  private var undelivered: [Incoming] = []

  private init(containerID: String) {
    container = CKContainer(identifier: containerID)
    let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    folder = support.appendingPathComponent("Sync", isDirectory: true)
    try? FileManager.default.createDirectory(
      at: folder.appendingPathComponent("files"), withIntermediateDirectories: true)
    base = Self.read([String: Data].self, from: folder.appendingPathComponent("base.json")) ?? [:]
    outbox = Self.read([String: Data].self, from: folder.appendingPathComponent("outbox.json")) ?? [:]
    owners = Self.read([String: String].self, from: folder.appendingPathComponent("owners.json")) ?? [:]
    fields = Self.read([String: Data].self, from: folder.appendingPathComponent("fields.json")) ?? [:]
    uploaded = Self.read(Set<String>.self, from: folder.appendingPathComponent("uploaded.json")) ?? []
  }

  // MARK: - Called by the app

  func start(_ receive: @escaping @Sendable (Incoming) -> Void) {
    self.receive = receive
    for incoming in undelivered { receive(incoming) }
    undelivered.removeAll()
    guard privateEngine == nil else { return }
    makeEngines()
    queue(Array(outbox.keys))
  }

  /// A document as the app has it now. Nothing is sent when iCloud already has it.
  func push(zone: String, json: Data) {
    guard let (doc, photos) = strip(json) else { return }
    for sha in photos where !uploaded.contains("\(zone)/\(sha)") {
      engine(for: zone)?.state.add(
        pendingRecordZoneChanges: [.saveRecord(recordID("file-\(sha)", zone))])
    }
    guard doc != base[zone], doc != outbox[zone] else { return }
    outbox[zone] = doc
    save()
    queue([zone])
  }

  /// The trip was deleted here: the owner deletes it from iCloud, anyone else leaves it.
  func remove(zone: String) {
    let known = owners[zone] != nil
    if isShared(zone) {
      sharedEngine?.state.add(pendingDatabaseChanges: [.deleteZone(zoneID(zone))])
    } else if let privateEngine {
      let id = zoneID(zone)
      privateEngine.state.remove(pendingDatabaseChanges: [.saveZone(CKRecordZone(zoneID: id))])
      privateEngine.state.remove(pendingRecordZoneChanges: [.saveRecord(recordID("trip", zone))])
      if known { privateEngine.state.add(pendingDatabaseChanges: [.deleteZone(id)]) }
    }
    drop(zone)
  }

  func syncNow() async {
    for engine in [privateEngine, sharedEngine].compactMap({ $0 }) {
      try? await engine.fetchChanges()
      try? await engine.sendChanges()
    }
  }

  /// The trip's share, made the first time, so others can join and edit it.
  func share(zone: String, title: String) async throws -> CKShare {
    guard let privateEngine else { throw Failure.notStarted }
    let id = CKRecord.ID(recordName: CKRecordNameZoneWideShare, zoneID: zoneID(zone))
    if isShared(zone) {
      guard let share = try await container.sharedCloudDatabase.record(for: id) as? CKShare
      else { throw Failure.noShare }
      return share
    }
    // The zone and its records must be on the server before they can be shared.
    try await privateEngine.sendChanges()
    let database = container.privateCloudDatabase
    if let share = try? await database.record(for: id) as? CKShare { return share }
    let share = CKShare(recordZoneID: zoneID(zone))
    share[CKShare.SystemFieldKey.title] = title
    share.publicPermission = .readWrite
    let (saved, _) = try await database.modifyRecords(saving: [share], deleting: [])
    guard case .success(let record)? = saved[share.recordID], let made = record as? CKShare else {
      if case .failure(let error)? = saved[share.recordID] { throw error }
      throw Failure.noShare
    }
    return made
  }

  /// Joins a trip someone shared, from the link they sent. The trip is fetched directly
  /// rather than waiting for the next sync, which can take a minute.
  func accept(_ metadata: CKShare.Metadata) async {
    let zone = metadata.share.recordID.zoneID
    guard metadata.participantRole != .owner else { return }
    let title = metadata.share[CKShare.SystemFieldKey.title] as? String ?? ""
    deliver(Incoming(joining: title))
    do {
      if metadata.participantStatus != .accepted { _ = try await container.accept(metadata) }
      owners[zone.zoneName] = zone.ownerName
      joining.insert(zone.zoneName)
      save()
    } catch {
      deliver(Incoming(joinFailed: true))
      return
    }
    // The shared database can take a moment to show a zone that was just joined.
    for delay in [0.0, 0.5, 1, 1.5, 2, 3, 4] {
      if delay > 0 { try? await Task.sleep(for: .seconds(delay)) }
      guard
        let changes = try? await container.sharedCloudDatabase.recordZoneChanges(
          inZoneWith: zone, since: nil)
      else { continue }
      let records = changes.modificationResultsByID.values.compactMap {
        try? $0.get().record
      }
      guard records.contains(where: { $0.recordID.recordName == "trip" }) else { continue }
      let incoming = absorb(records)
      save()
      deliver(incoming)
      Task { try? await sharedEngine?.fetchChanges() }
      return
    }
    // Leave it to the regular sync, and say so.
    deliver(Incoming(joinFailed: true))
    Task { try? await sharedEngine?.fetchChanges() }
  }

  private func deliver(_ incoming: Incoming) {
    if let receive { receive(incoming) } else { undelivered.append(incoming) }
  }

  // MARK: - CKSyncEngineDelegate

  func handleEvent(_ event: CKSyncEngine.Event, syncEngine: CKSyncEngine) async {
    let shared = syncEngine === sharedEngine
    switch event {
    case .stateUpdate(let update):
      write(update.stateSerialization, to: shared ? "state-shared.json" : "state-private.json")

    case .accountChange(let change):
      guard !shared else { break }
      switch change.changeType {
      case .signIn: receive?(Incoming(resend: true))
      case .signOut: forget()
      case .switchAccounts:
        forget()
        receive?(Incoming(resend: true))
      @unknown default: break
      }

    case .fetchedDatabaseChanges(let changes):
      var incoming = Incoming()
      for modification in changes.modifications {
        owners[modification.zoneID.zoneName] = modification.zoneID.ownerName
      }
      for deletion in changes.deletions {
        drop(deletion.zoneID.zoneName)
        incoming.gone.append(deletion.zoneID.zoneName)
      }
      save()
      if !incoming.gone.isEmpty { receive?(incoming) }

    case .fetchedRecordZoneChanges(let changes):
      let incoming = absorb(changes.modifications.map(\.record))
      save()
      if !incoming.documents.isEmpty { receive?(incoming) }

    case .sentDatabaseChanges(let sent):
      for zone in sent.savedZones { owners[zone.zoneID.zoneName] = zone.zoneID.ownerName }
      save()

    case .sentRecordZoneChanges(let sent):
      var incoming = Incoming()
      var again: [String] = []
      for record in sent.savedRecords {
        keepFields(of: record)
        let zone = record.recordID.zoneID.zoneName
        let name = record.recordID.recordName
        if name.hasPrefix("file-") {
          uploaded.insert("\(zone)/\(name.dropFirst(5))")
        } else if let text = record.encryptedValues[Self.jsonField] as? String {
          let doc = Data(text.utf8)
          base[zone] = doc
          if outbox[zone] == doc { outbox.removeValue(forKey: zone) }
        }
      }
      for failure in sent.failedRecordSaves {
        let id = failure.record.recordID
        let zone = id.zoneID.zoneName
        switch failure.error.code {
        case .serverRecordChanged:
          // Someone else wrote first: merge theirs, and send the result if it differs.
          if let theirs = failure.error.serverRecord {
            keepFields(of: theirs)
            if let text = theirs.encryptedValues[Self.jsonField] as? String,
              let doc = take(Data(text.utf8), zone: zone)
            {
              incoming.documents[zone] = doc
            }
          }
        case .zoneNotFound, .userDeletedZone:
          if isShared(zone) {
            drop(zone)
            incoming.gone.append(zone)
          } else {
            owners.removeValue(forKey: zone)
            again.append(zone)
          }
        case .unknownItem:
          fields.removeValue(forKey: key(id))
          again.append(zone)
        default:
          break
        }
      }
      save()
      if !incoming.documents.isEmpty || !incoming.gone.isEmpty { receive?(incoming) }
      queue(again)

    default:
      break
    }
  }

  func nextRecordZoneChangeBatch(
    _ context: CKSyncEngine.SendChangesContext, syncEngine: CKSyncEngine
  ) async -> CKSyncEngine.RecordZoneChangeBatch? {
    let pending = syncEngine.state.pendingRecordZoneChanges.filter {
      context.options.scope.contains($0)
    }
    guard !pending.isEmpty else { return nil }
    return await CKSyncEngine.RecordZoneChangeBatch(pendingChanges: pending) { id in
      await self.recordToSend(id, engine: syncEngine)
    }
  }

  // MARK: - Documents

  /// Merges a document iCloud has into this device's, and returns the result for the app.
  /// Takes fetched records in: documents merged with this device's edits, and photos.
  private func absorb(_ records: [CKRecord]) -> Incoming {
    var incoming = Incoming()
    var photosFor = Set<String>()
    // Photos first, so a document that arrives with them can show them.
    let photosFirst =
      records.filter { $0.recordID.recordName.hasPrefix("file-") }
      + records.filter { !$0.recordID.recordName.hasPrefix("file-") }
    for record in photosFirst {
      let zone = record.recordID.zoneID.zoneName
      owners[zone] = record.recordID.zoneID.ownerName
      guard record.recordType == Self.recordType else { continue }
      keepFields(of: record)
      let name = record.recordID.recordName
      if name.hasPrefix("file-") {
        let sha = String(name.dropFirst(5))
        if let asset = record[Self.fileField] as? CKAsset, let url = asset.fileURL,
          let data = try? Data(contentsOf: url)
        {
          try? data.write(to: blob(sha), options: .atomic)
          uploaded.insert("\(zone)/\(sha)")
          photosFor.insert(zone)
        }
      } else if name == "trip" || name == "profile",
        let text = record.encryptedValues[Self.jsonField] as? String
      {
        if let doc = take(Data(text.utf8), zone: zone) { incoming.documents[zone] = doc }
      }
    }
    for zone in photosFor where incoming.documents[zone] == nil {
      if let doc = outbox[zone] ?? base[zone] { incoming.documents[zone] = restore(doc) }
    }
    incoming.joined = incoming.documents.keys.filter { joining.contains($0) }
    joining.subtract(incoming.joined)
    return incoming
  }

  private func take(_ theirs: Data, zone: String) -> Data? {
    guard let theirObject = try? JSONSerialization.jsonObject(with: theirs) else { return nil }
    let theirs = Self.canonical(theirObject)
    defer { base[zone] = theirs }
    guard let ours = outbox[zone] ?? base[zone], ours != theirs,
      let ourObject = try? JSONSerialization.jsonObject(with: ours)
    else {
      outbox.removeValue(forKey: zone)
      return restore(theirs)
    }
    let common = base[zone].flatMap { try? JSONSerialization.jsonObject(with: $0) }
    let merged = Self.canonical(Self.merge(common, ourObject, theirObject) ?? theirObject)
    if merged == theirs {
      outbox.removeValue(forKey: zone)
    } else {
      outbox[zone] = merged
      queue([zone])
    }
    return restore(merged)
  }

  /// Three-way merge of JSON values. Lists of objects with ids merge item by item;
  /// where both sides changed the same value, this device's edit wins.
  static func merge(_ base: Any?, _ ours: Any?, _ theirs: Any?) -> Any? {
    if same(ours, theirs) || same(base, ours) { return theirs }
    if same(base, theirs) { return ours }
    if let ours = ours as? [String: Any], let theirs = theirs as? [String: Any] {
      let base = base as? [String: Any] ?? [:]
      var out: [String: Any] = [:]
      for key in Set(ours.keys).union(theirs.keys) {
        if let value = merge(base[key], ours[key], theirs[key]) { out[key] = value }
      }
      return out
    }
    if let ours = ours as? [[String: Any]], let theirs = theirs as? [[String: Any]],
      (ours + theirs).allSatisfy({ $0["id"] is String })
    {
      let base = (base as? [[String: Any]] ?? []).filter { $0["id"] is String }
      let before = Dictionary(base.map { ($0["id"] as! String, $0) }, uniquingKeysWith: { a, _ in a })
      let mine = Dictionary(ours.map { ($0["id"] as! String, $0) }, uniquingKeysWith: { a, _ in a })
      let other = Dictionary(theirs.map { ($0["id"] as! String, $0) }, uniquingKeysWith: { a, _ in a })
      var out: [Any] = []
      for item in theirs {
        let id = item["id"] as! String
        if let mineItem = mine[id] {
          if let merged = merge(before[id], mineItem, item) { out.append(merged) }
        } else if let old = before[id], same(old, item) {
          continue  // Deleted here and untouched there.
        } else {
          out.append(item)
        }
      }
      for item in ours where other[item["id"] as! String] == nil {
        let id = item["id"] as! String
        if let old = before[id], same(old, item) { continue }  // Deleted there.
        out.append(item)
      }
      return out
    }
    return ours
  }

  private static func same(_ a: Any?, _ b: Any?) -> Bool {
    switch (a, b) {
    case (nil, nil): return true
    case (let a?, let b?): return (a as AnyObject).isEqual(b)
    default: return false
    }
  }

  private static func canonical(_ object: Any) -> Data {
    (try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])) ?? Data()
  }

  /// Moves photos out of a document into files, so the document stays small.
  private func strip(_ json: Data) -> (Data, [String])? {
    guard var doc = try? JSONSerialization.jsonObject(with: json) as? [String: Any] else {
      return nil
    }
    var photos: [String] = []
    func pull(_ object: inout [String: Any], _ key: String, _ fileKey: String) {
      if let text = object[key] as? String, let data = Data(base64Encoded: text) {
        let sha = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
        if !FileManager.default.fileExists(atPath: blob(sha).path) {
          try? data.write(to: blob(sha), options: .atomic)
        }
        object[fileKey] = sha
        photos.append(sha)
      }
      object[key] = nil
    }
    pull(&doc, "cover", "coverFile")
    pull(&doc, "photo", "photoFile")
    if var travelers = doc["travelers"] as? [[String: Any]] {
      for index in travelers.indices { pull(&travelers[index], "photo", "photoFile") }
      doc["travelers"] = travelers
    }
    return (Self.canonical(doc), photos)
  }

  /// Puts photos this device has back into a document.
  private func restore(_ doc: Data) -> Data {
    guard var object = try? JSONSerialization.jsonObject(with: doc) as? [String: Any] else {
      return doc
    }
    func put(_ object: inout [String: Any], _ key: String, _ fileKey: String) {
      if let sha = object[fileKey] as? String, let data = try? Data(contentsOf: blob(sha)) {
        object[key] = data.base64EncodedString()
      }
    }
    put(&object, "cover", "coverFile")
    put(&object, "photo", "photoFile")
    if var travelers = object["travelers"] as? [[String: Any]] {
      for index in travelers.indices { put(&travelers[index], "photo", "photoFile") }
      object["travelers"] = travelers
    }
    return Self.canonical(object)
  }

  private func blob(_ sha: String) -> URL {
    folder.appendingPathComponent("files/\(sha)")
  }

  // MARK: - Engines

  private func makeEngines() {
    privateEngine = CKSyncEngine(
      CKSyncEngine.Configuration(
        database: container.privateCloudDatabase,
        stateSerialization: Self.read(
          CKSyncEngine.State.Serialization.self,
          from: folder.appendingPathComponent("state-private.json")),
        delegate: self))
    sharedEngine = CKSyncEngine(
      CKSyncEngine.Configuration(
        database: container.sharedCloudDatabase,
        stateSerialization: Self.read(
          CKSyncEngine.State.Serialization.self,
          from: folder.appendingPathComponent("state-shared.json")),
        delegate: self))
  }

  private func engine(for zone: String) -> CKSyncEngine? {
    isShared(zone) ? sharedEngine : privateEngine
  }

  private func recordToSend(_ id: CKRecord.ID, engine: CKSyncEngine) -> CKRecord? {
    let zone = id.zoneID.zoneName
    let name = id.recordName
    let record = knownRecord(id) ?? CKRecord(recordType: Self.recordType, recordID: id)
    if name.hasPrefix("file-") {
      let url = blob(String(name.dropFirst(5)))
      guard FileManager.default.fileExists(atPath: url.path) else {
        engine.state.remove(pendingRecordZoneChanges: [.saveRecord(id)])
        return nil
      }
      record[Self.fileField] = CKAsset(fileURL: url)
      return record
    }
    guard let doc = outbox[zone] else {
      engine.state.remove(pendingRecordZoneChanges: [.saveRecord(id)])
      return nil
    }
    record.encryptedValues[Self.jsonField] = String(decoding: doc, as: UTF8.self)
    return record
  }

  /// Tells the engines about documents waiting in the outbox, and new zones of the person's own.
  private func queue(_ zones: [String]) {
    guard let privateEngine, let sharedEngine else { return }
    for zone in zones where outbox[zone] != nil {
      let change = CKSyncEngine.PendingRecordZoneChange.saveRecord(recordID(documentName(zone), zone))
      if isShared(zone) {
        sharedEngine.state.add(pendingRecordZoneChanges: [change])
      } else {
        if owners[zone] == nil {
          privateEngine.state.add(pendingDatabaseChanges: [.saveZone(CKRecordZone(zoneID: zoneID(zone)))])
        }
        privateEngine.state.add(pendingRecordZoneChanges: [change])
      }
    }
  }

  private func documentName(_ zone: String) -> String {
    zone == Self.profileZone ? "profile" : "trip"
  }

  private func drop(_ zone: String) {
    owners.removeValue(forKey: zone)
    base.removeValue(forKey: zone)
    outbox.removeValue(forKey: zone)
    fields = fields.filter { !$0.key.hasPrefix("\(zone)/") }
    uploaded = uploaded.filter { !$0.hasPrefix("\(zone)/") }
    save()
  }

  /// After a sign-out or account switch: what was known about the old account no longer holds.
  private func forget() {
    base = [:]
    outbox = [:]
    owners = [:]
    fields = [:]
    uploaded = []
    for name in [
      "state-private.json", "state-shared.json", "base.json", "outbox.json", "owners.json",
      "fields.json", "uploaded.json",
    ] {
      try? FileManager.default.removeItem(at: folder.appendingPathComponent(name))
    }
    makeEngines()
  }

  private func isShared(_ zone: String) -> Bool {
    if let owner = owners[zone] { return owner != CKCurrentUserDefaultName }
    return false
  }

  private func zoneID(_ zone: String) -> CKRecordZone.ID {
    CKRecordZone.ID(zoneName: zone, ownerName: owners[zone] ?? CKCurrentUserDefaultName)
  }

  private func recordID(_ name: String, _ zone: String) -> CKRecord.ID {
    CKRecord.ID(recordName: name, zoneID: zoneID(zone))
  }

  private func key(_ id: CKRecord.ID) -> String {
    "\(id.zoneID.zoneName)/\(id.recordName)"
  }

  private func keepFields(of record: CKRecord) {
    let archiver = NSKeyedArchiver(requiringSecureCoding: true)
    record.encodeSystemFields(with: archiver)
    archiver.finishEncoding()
    fields[key(record.recordID)] = archiver.encodedData
  }

  private func knownRecord(_ id: CKRecord.ID) -> CKRecord? {
    guard let data = fields[key(id)], let unarchiver = try? NSKeyedUnarchiver(forReadingFrom: data)
    else { return nil }
    unarchiver.requiresSecureCoding = true
    return CKRecord(coder: unarchiver)
  }

  private func save() {
    write(base, to: "base.json")
    write(outbox, to: "outbox.json")
    write(owners, to: "owners.json")
    write(fields, to: "fields.json")
    write(uploaded, to: "uploaded.json")
  }

  private func write<T: Encodable>(_ value: T, to name: String) {
    guard let data = try? JSONEncoder().encode(value) else { return }
    try? data.write(
      to: folder.appendingPathComponent(name),
      options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
  }

  private static func read<T: Decodable>(_ type: T.Type, from url: URL) -> T? {
    guard let data = try? Data(contentsOf: url) else { return nil }
    return try? JSONDecoder().decode(type, from: data)
  }
}

// MARK: - Joining shared trips

final class TupaAppDelegate: NSObject, UIApplicationDelegate {
  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    application.registerForRemoteNotifications()
    return true
  }

  func application(
    _ application: UIApplication, configurationForConnecting session: UISceneSession,
    options: UIScene.ConnectionOptions
  ) -> UISceneConfiguration {
    let configuration = UISceneConfiguration(name: nil, sessionRole: session.role)
    configuration.delegateClass = TupaSceneDelegate.self
    return configuration
  }
}

final class TupaSceneDelegate: NSObject, UIWindowSceneDelegate {
  func scene(
    _ scene: UIScene, willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    if let metadata = connectionOptions.cloudKitShareMetadata {
      Task { await TripSync.shared.accept(metadata) }
    }
  }

  func windowScene(
    _ windowScene: UIWindowScene, userDidAcceptCloudKitShareWith metadata: CKShare.Metadata
  ) {
    Task { await TripSync.shared.accept(metadata) }
  }
}

/// What the share sheet sends to invite people to a trip.
struct TripInvite: Transferable {
  let zone: String
  let title: String
  static var transferRepresentation: some TransferRepresentation {
    CKShareTransferRepresentation { invite in
      .prepareShare(container: TripSync.shared.container) {
        try await TripSync.shared.share(zone: invite.zone, title: invite.title)
      }
    }
  }
}
