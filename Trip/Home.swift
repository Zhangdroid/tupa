import Combine
import MapKit
import PhotosUI
import SwiftUI
import UIKit

struct HomeView: View {
  @Binding var profile: Profile
  @Binding var trips: [Trip]
  let namespace: Namespace.ID
  @ViewState private var showingSettings = false
  @ViewState private var showingEditor = false
  @ViewState private var editingTrip: Trip?
  @ViewState private var showPast = false
  @Environment(\.tripNow) private var today: Date
  private var sortedTrips: [Trip] { trips.sorted { $0.start < $1.start } }
  private var featured: Trip? {
    sortedTrips.first(where: {
      $0.undated != true && $0.start <= today && $0.end >= $0.calendar.startOfDay(for: today)
    })
      ?? sortedTrips.first(where: {
        $0.undated != true && $0.end >= $0.calendar.startOfDay(for: today)
      })
      ?? sortedTrips.first(where: { $0.undated == true })
  }
  private var pastTrips: [Trip] {
    trips.filter { $0.undated != true && $0.end < $0.calendar.startOfDay(for: today) }
      .sorted { $0.end > $1.end }
  }
  private var upcomingTrips: [Trip] {
    let dated = sortedTrips.filter {
      $0.undated != true && $0.end >= $0.calendar.startOfDay(for: today) && $0.id != featured?.id
    }
    let undated = sortedTrips.filter { $0.undated == true && $0.id != featured?.id }
    return dated + undated
  }

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 24) {
        HStack(alignment: .bottom) {
          VStack(alignment: .leading, spacing: 4) {
            Text(today, format: .dateTime.weekday(.abbreviated).month(.abbreviated).day())
              .textCase(.uppercase).font(.custom("Tupa-Strong", size: 11)).tracking(1)
              .foregroundStyle(.secondary)
            Text("Trips").font(.custom("Tupa-Display", size: 34))
          }
          Spacer()
          Button {
            showingSettings = true
          } label: {
            ActionLine("settings", 23)
          }
          .buttonStyle(.glass).buttonBorderShape(.circle).controlSize(.large).accessibilityLabel(
            "Settings")
          Button {
            showingEditor = true
          } label: {
            ActionLine("plus", 25)
          }
          .buttonStyle(.glassProminent).buttonBorderShape(.circle).controlSize(.large)
          .accessibilityLabel("New trip")
        }
        if let featured {
          NavigationLink(value: featured.id) {
            HomeTripCard(trip: featured, featured: true, now: today)
          }
          .buttonStyle(.plain).matchedTransitionSource(id: featured.id, in: namespace).contextMenu {
            tripActions(featured)
          }
          .overlay(alignment: .bottomTrailing) {
            if let item = featured.next(at: today), featured.isActive(today), item.hasPlace {
              DirectionsButton(stop: item, profile: $profile, inline: true).foregroundStyle(.white)
                .padding(.trailing, 24).padding(
                  .bottom, 21)
            }
          }
          if !upcomingTrips.isEmpty {
            VStack(alignment: .leading, spacing: 14) {
              Text("Upcoming").font(.custom("Tupa-Display", size: 22))
              ForEach(Array(upcomingTrips.enumerated()), id: \.element.id) { index, trip in
                NavigationLink(value: trip.id) {
                  HomeTripCard(trip: trip, now: today, upcomingIndex: index)
                }
                .buttonStyle(.plain).matchedTransitionSource(id: trip.id, in: namespace).contextMenu
                { tripActions(trip) }
              }
            }
          }
        } else if trips.isEmpty {
          VStack(alignment: .leading, spacing: 18) {
            HomeTripCard(trip: nil, featured: true)
            Text("A little room for the places you’re going.").font(.body).foregroundStyle(
              .secondary)
            Button("Plan your first trip", systemImage: "plus") { showingEditor = true }
              .buttonStyle(.glassProminent)
            Button("Explore a sample trip", systemImage: "sparkles") { addSample() }
              .buttonStyle(.bordered)
          }
        }
        if !pastTrips.isEmpty {
          VStack(spacing: 10) {
            Button {
              withAnimation(.snappy) { showPast.toggle() }
            } label: {
              HStack {
                Text("PAST TRIPS").font(.caption.weight(.semibold)).tracking(1.1).foregroundStyle(
                  .secondary)
                Spacer()
                Text("\(pastTrips.count)").foregroundStyle(.tertiary)
                Image(systemName: showPast ? "chevron.up" : "chevron.down").foregroundStyle(
                  .tertiary)
              }
            }.buttonStyle(.plain).accessibilityLabel("Past trips, \(pastTrips.count)")
              .accessibilityValue(showPast ? "Expanded" : "Collapsed")
            if showPast {
              ForEach(pastTrips) { trip in
                NavigationLink(value: trip.id) {
                  HomeTripCard(trip: trip, compact: true, now: today)
                }
                .buttonStyle(.plain).matchedTransitionSource(id: trip.id, in: namespace)
                .contextMenu { tripActions(trip) }
              }.transition(.opacity.combined(with: .move(edge: .top)))
            }
          }
        }
      }
      .padding(.horizontal, 16).padding(.top, 12).padding(.bottom, 40)
    }
    .background {
      LinearGradient(
        colors: [Color.orange.opacity(0.08), .clear], startPoint: .top, endPoint: .center
      ).ignoresSafeArea()
    }
    .sheet(isPresented: $showingSettings) { SettingsView(profile: $profile).sheetStyle() }
    .sheet(isPresented: $showingEditor) {
      NavigationStack { TripEditor(trips: $trips, profile: profile) }.sheetStyle()
    }
    .sheet(item: $editingTrip) { trip in
      NavigationStack { TripEditor(trips: $trips, profile: profile, existing: trip) }.sheetStyle()
    }
  }

  @ViewBuilder private func tripActions(_ trip: Trip) -> some View {
    Button("Edit trip", systemImage: "pencil") { editingTrip = trip }
    Button("Delete trip", systemImage: "trash", role: .destructive) {
      withAnimation { trips.removeAll { $0.id == trip.id } }
    }
  }

  private func addSample() {
    var sample = Sample.make(japan: false, shift: -1, now: today)
    sample.travelers[0].name = profile.name
    sample.travelers[0].emoji = profile.emoji
    sample.travelers[0].photo = profile.photo
    withAnimation { trips.append(sample) }
  }
}

extension Stop {
  var hasPlace: Bool {
    (latitude != nil && longitude != nil) || (!location.isEmpty && !location.contains("→"))
  }
}
extension Trip {
  func isActive(_ now: Date) -> Bool {
    undated != true && calendar.startOfDay(for: start) <= now
      && end >= calendar.startOfDay(for: now)
  }
  func next(at now: Date) -> Stop? {
    items.filter { $0.date >= now || ($0.end ?? $0.date) > now && $0.kind != "Lodging" }.min {
      $0.date < $1.date
    }
  }
  var dateLine: String {
    guard undated != true else { return city }
    let f = DateIntervalFormatter()
    f.timeZone = calendar.timeZone
    f.dateTemplate = "MMMd"
    return [f.string(from: start, to: max(start, end)), city].filter { !$0.isEmpty }.joined(
      separator: " · ")
  }
  func local(_ date: Date, day: Bool = false) -> String {
    let f = DateFormatter()
    f.timeZone = calendar.timeZone
    if day { f.setLocalizedDateFormatFromTemplate("EEE MMM d") } else { f.timeStyle = .short }
    return f.string(from: date)
  }
  func daysTo(_ date: Date, from now: Date) -> Int {
    calendar.dateComponents(
      [.day], from: calendar.startOfDay(for: now), to: calendar.startOfDay(for: date)
    ).day ?? 0
  }
}

private struct HomeTripCard: View {
  var trip: Trip?
  var featured = false
  var compact = false
  var now = Date()
  var upcomingIndex = 0
  @ScaledMetric var extra: CGFloat = 48
  var body: some View {
    Group {
      if compact, let trip {
        HStack(spacing: 12) {
          CoverView(trip: trip).frame(width: 52, height: 52).clipShape(.rect(cornerRadius: 12))
          VStack(alignment: .leading, spacing: 4) {
            Text(trip.title).font(.custom("Tupa-Strong", size: 17)).lineLimit(2)
            Text(trip.dateLine).font(.custom("Tupa-Text", size: 13)).foregroundStyle(.secondary)
              .lineLimit(1)
          }
          Spacer()
          ActionLine("chevron", 18).foregroundStyle(.secondary)
        }.padding(.vertical, 6)
      } else {
        GeometryReader { geo in
          ZStack(alignment: .bottomLeading) {
            CoverView(trip: trip)
            LinearGradient(
              stops: [
                .init(color: .black.opacity(0.18), location: 0),
                .init(color: .clear, location: 0.3),
                .init(color: .black.opacity(0.18), location: 0.48),
                .init(color: .black.opacity(0.69), location: 1),
              ], startPoint: .top, endPoint: .bottom)
            VStack(alignment: .leading, spacing: 12) {
              if let trip {
                HStack {
                  Text("\(trip.local(now)) there · \(status(trip))").font(
                    .custom("Tupa-Strong", size: 13)
                  ).padding(.horizontal, 12).padding(.vertical, 8).glassEffect(
                    .clear.tint(.black.opacity(0.24))
                  ).environment(\.colorScheme, .dark)
                  Spacer()
                  TravelerStack(people: trip.travelers)
                }
              }
              Spacer(minLength: 0)
              VStack(alignment: .leading, spacing: 4) {
                Text(trip?.dateLine ?? "Tupa").textCase(.uppercase).font(
                  .custom("Tupa-Strong", size: 11)
                ).tracking(1).lineLimit(1)
                TripTitle(title: trip?.title ?? "Where will you go?", width: geo.size.width - 32)
              }.shadow(color: .black.opacity(0.2), radius: 3)
              if featured, let trip { dock(trip) }
            }.padding(16).foregroundStyle(.white)
          }.clipShape(.rect(cornerRadius: 28)).shadow(color: .black.opacity(0.1), radius: 12, y: 6)
        }
        .containerRelativeFrame(.vertical) { height, _ in
          (featured ? min(520, max(408, (height + 90) * 0.49)) : 230) + max(0, extra - 48) * 2
        }
      }
    }
  }
  private func status(_ t: Trip) -> String {
    if t.undated == true { return "Someday" }
    if t.isActive(now) {
      return "Day \(1+t.daysTo(now,from:t.start)) of \(1+t.daysTo(t.end,from:t.start))"
    }
    let days = t.daysTo(t.start, from: now)
    return days == 1 ? "Tomorrow" : "In \(days) days"
  }
  private func dock(_ t: Trip) -> some View {
    let stop = t.isActive(now) ? t.next(at: now) : nil
    return HStack(spacing: 12) {
      VStack(alignment: .leading, spacing: 2) {
        if let stop {
          let diff = t.daysTo(stop.date, from: now)
          Text(stop.date <= now ? "Now" : "Up next").font(.custom("Tupa-Text", size: 12)).opacity(
            0.85)
          Text(stop.title).font(.custom("Tupa-Strong", size: 15)).lineLimit(1)
          if diff > 1 { Text(t.local(stop.date, day: true)).font(.caption2) }
        } else {
          Text(t.isActive(now) ? "Today" : "Your plan").font(.custom("Tupa-Text", size: 12))
          Text(
            t.isActive(now)
              ? "Nothing else planned" : "\(t.items.count) stops · \(t.ideas.count) ideas"
          ).font(.custom("Tupa-Strong", size: 15))
        }
      }
      Spacer(minLength: 0)
      if let stop, stop.date > now {
        Text(t.daysTo(stop.date, from: now) == 1 ? "Tomorrow" : t.local(stop.date)).font(
          .custom("Tupa-Strong", size: 13))
      }
      if stop?.hasPlace == true {
        Rectangle().fill(.white.opacity(0.25)).frame(width: 1, height: 22).padding(.trailing, 40)
      } else {
        ActionLine("arrowRight", 19)
      }
    }.padding(.leading, 20).padding(.trailing, 16).padding(.vertical, 8).frame(minHeight: 56)
      .glassEffect(.clear.tint(.black.opacity(0.22)), in: .rect(cornerRadius: 18)).environment(
        \.colorScheme, .dark)
  }
}

struct TripEditor: View {
  @Binding var trips: [Trip]
  let profile: Profile
  var existing: Trip? = nil
  @Environment(\.dismiss) private var dismiss
  @ViewState private var title = ""
  @ViewState private var city = ""
  @ViewState private var start = Calendar.current.startOfDay(for: Date())
  @ViewState private var end = Calendar.current.date(byAdding: .day, value: 4, to: Date()) ?? Date()
  @ViewState private var cover: Data?
  @ViewState private var photoItem: PhotosPickerItem?
  @ViewState private var unsplash: CoverPhoto?
  @ViewState private var photoQuery = ""
  @ViewState private var photoChoices: [CoverPhoto] = []
  @ViewState private var photosLoading = false
  @ViewState private var photosError = false
  @ViewState private var suggestions: [MKLocalSearchCompletion] = []
  @ViewState private var timeZone = TimeZone.current.identifier
  @ViewState private var latitude: Double?
  @ViewState private var longitude: Double?
  @StateObject private var searchCompleter = PlaceCompleter()

  private var editing: Bool { existing != nil }
  var body: some View {
    Form {
      Section {
        ZStack(alignment: .bottomLeading) {
          CoverView(trip: draftTrip).frame(height: 210).overlay(
            LinearGradient(
              colors: [.clear, .black.opacity(0.6)], startPoint: .center, endPoint: .bottom))
          TextField("Trip name", text: $title).font(
            .custom("Tupa-Display", size: 28)
          ).foregroundStyle(.white).padding(18)
        }.listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
        PhotosPicker(selection: $photoItem, matching: .images) {
          Label(cover == nil ? "Choose a cover photo" : "Change cover photo", systemImage: "photo")
        }.onChange(of: photoItem) { _, item in
          Task {
            if let data = try? await item?.loadTransferable(type: Data.self) {
              cover = data
              unsplash = nil
            }
          }
        }
        TextField("Search Unsplash", text: $photoQuery).tupaField().autocorrectionDisabled()
          .onChange(of: photoQuery) { _, query in Task { await searchPhotos(query) } }
        if photosLoading {
          ProgressView("Finding photos…")
        } else if photosError {
          Text("Photos are unavailable right now.").font(.caption).foregroundStyle(.secondary)
        } else if !photoChoices.isEmpty {
          ScrollView(.horizontal) {
            HStack(spacing: 10) {
              ForEach(photoChoices) { photo in
                Button {
                  choose(photo)
                } label: {
                  ZStack(alignment: .bottomTrailing) {
                    AsyncImage(url: photo.thumb) { image in
                      image.resizable().scaledToFill()
                    } placeholder: {
                      Color.secondary.opacity(0.2)
                    }
                    .frame(width: 120, height: 86).clipShape(RoundedRectangle(cornerRadius: 12))
                    if unsplash?.id == photo.id {
                      Image(systemName: "checkmark.circle.fill").padding(5).foregroundStyle(.white)
                        .background(.black.opacity(0.45), in: Circle())
                    }
                  }
                }.buttonStyle(.plain).accessibilityLabel("Photo by \(photo.author)")
              }
            }
          }.scrollIndicators(.hidden)
          if let selected = unsplash {
            Text("Photo by \(selected.author) on Unsplash").font(.caption).foregroundStyle(
              .secondary)
          }
        }
        HStack {
          Spacer()
          Button {
            cover = nil
            unsplash = nil
            photoItem = nil
          } label: {
            Label("Use illustration", systemImage: "sparkles")
          }
        }
      }
      Section("Destination") {
        TextField("City or place", text: $city).textContentType(.addressCity).onChange(of: city) {
          _, value in searchCompleter.search(value)
        }
        ForEach(Array(searchCompleter.results.prefix(4).enumerated()), id: \.offset) { _, result in
          Button {
            Task { await select(result) }
          } label: {
            VStack(alignment: .leading) {
              Text(result.title)
              if !result.subtitle.isEmpty {
                Text(result.subtitle).font(.caption).foregroundStyle(.secondary)
              }
            }
          }
        }
      }
      Section("Dates") {
        DatePicker("Arrive", selection: $start, displayedComponents: .date)
        DatePicker("Leave", selection: $end, in: start..., displayedComponents: .date)
        LabeledContent(
          "Time zone",
          value: TimeZone(identifier: timeZone)?.localizedName(for: .standard, locale: .current)
            ?? timeZone)
      }
      if !profile.name.isEmpty {
        Section {
          HStack {
            Text(profile.emoji)
            Text(profile.name)
          }
        }
      }
    }
    .scrollContentBackground(.hidden).navigationTitle(editing ? "Edit trip" : "New trip")
    .navigationBarTitleDisplayMode(.inline)
    .toolbar {
      ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
      ToolbarItem(placement: .confirmationAction) {
        Button("Save") { save() }.disabled(
          title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
      }
    }
    .onAppear {
      if let existing {
        title = existing.title
        city = existing.city
        start = existing.start
        end = existing.end
        cover = existing.cover
        unsplash = existing.unsplash
        photoQuery = existing.city
        timeZone = existing.timeZone
        latitude = existing.latitude
        longitude = existing.longitude
      }
    }
    .onChange(of: start) { _, day in if end < day { end = day } }
  }

  private var draftTrip: Trip? {
    Trip(
      title: title.isEmpty ? "Where will you go?" : title, city: city, start: start, end: end,
      timeZone: timeZone, latitude: latitude, longitude: longitude, cover: cover, unsplash: unsplash
    )
  }
  private func save() {
    let clean = title.trimmingCharacters(in: .whitespacesAndNewlines)
    if let existing, let index = trips.firstIndex(where: { $0.id == existing.id }) {
      var updated = existing
      updated.title = clean
      updated.city = city
      updated.undated = false
      updated.start = start
      updated.end = end
      updated.timeZone = timeZone
      updated.latitude = latitude
      updated.longitude = longitude
      updated.cover = cover
      updated.unsplash = unsplash
      trips[index] = updated
    } else {
      trips.append(
        Trip(
          title: clean, city: city, start: start, end: end, timeZone: timeZone, latitude: latitude,
          longitude: longitude, cover: cover,
          travelers: [Traveler(name: profile.name, emoji: profile.emoji, photo: profile.photo)],
          unsplash: unsplash))
    }
    dismiss()
  }
  @MainActor private func searchPhotos(_ input: String) async {
    let query = input.trimmingCharacters(in: .whitespacesAndNewlines)
    guard query.count >= 2 else {
      photoChoices = []
      photosLoading = false
      photosError = false
      return
    }
    photosLoading = true
    photosError = false
    do {
      try await Task.sleep(for: .milliseconds(800))
      guard query == photoQuery.trimmingCharacters(in: .whitespacesAndNewlines) else { return }
      let found = try await CoverPhotoService.search(query)
      guard query == photoQuery.trimmingCharacters(in: .whitespacesAndNewlines) else { return }
      photoChoices = found
    } catch {
      if query == photoQuery.trimmingCharacters(in: .whitespacesAndNewlines) { photosError = true }
    }
    photosLoading = false
  }
  private func choose(_ photo: CoverPhoto) {
    unsplash = photo
    cover = nil
    photoItem = nil
    Task { await CoverPhotoService.track(photo) }
  }
  @MainActor private func select(_ result: MKLocalSearchCompletion) async {
    let request = MKLocalSearch.Request(completion: result)
    guard let item = try? await MKLocalSearch(request: request).start().mapItems.first,
      let zone = item.timeZone
    else { return }
    let coordinate = item.location.coordinate
    city = [result.title, result.subtitle].filter { !$0.isEmpty }.joined(separator: ", ")
    latitude = coordinate.latitude
    longitude = coordinate.longitude
    timeZone = zone.identifier
    searchCompleter.results = []
  }
}

@MainActor
private final class PlaceCompleter: NSObject, ObservableObject,
  @preconcurrency MKLocalSearchCompleterDelegate
{
  @Published var results: [MKLocalSearchCompletion] = []
  private let completer = MKLocalSearchCompleter()
  override init() {
    super.init()
    completer.delegate = self
    completer.resultTypes = [.address, .pointOfInterest]
  }
  func search(_ text: String) { completer.queryFragment = text }
  func completerDidUpdateResults(_ completer: MKLocalSearchCompleter) {
    results = completer.results
  }
}
