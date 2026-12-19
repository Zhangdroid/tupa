import Combine
import MapKit
import PhotosUI
import SwiftUI
import UIKit

struct HomeView: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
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
        HStack(alignment: .center) {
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
            PersonAvatar(name: profile.name, emoji: profile.emoji, photo: profile.photo, size: 44)
              .contentShape(Circle())
          }.buttonStyle(.plain).accessibilityLabel("Settings")
        }.zIndex(1)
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
          VStack(spacing: 12) {
            ZStack(alignment: .bottomLeading) {
              CoverView(trip: nil)
              LinearGradient(
                colors: [.clear, .black.opacity(0.69)], startPoint: .center, endPoint: .bottom)
              VStack(alignment: .leading, spacing: 20) {
                Text("Where will you go?").font(.custom("Tupa-Display", size: 40))
                  .foregroundStyle(.white).accessibilityAddTraits(.isHeader)
                Button {
                  showingEditor = true
                } label: {
                  HStack(spacing: 8) {
                    ActionLine("plus", 20)
                    Text("Plan your first trip").font(.custom("Tupa-Strong", size: 17))
                  }.padding(.horizontal, 6).frame(minHeight: 34)
                }.buttonStyle(.glassProminent).tint(.white).foregroundStyle(.black)
              }.padding(24)
            }.containerRelativeFrame(.vertical) { h, _ in max(384, min(h * 0.69, 590)) }
              .clipShape(.rect(cornerRadius: 32))
            Button {
              withAnimation(reduceMotion ? nil : .smooth) { addSample() }
            } label: {
              HStack(spacing: 8) {
                ActionLine("compass", 19)
                Text("Explore a sample trip").font(.custom("Tupa-Strong", size: 16))
              }.frame(minHeight: 48)
            }.buttonStyle(.plain).foregroundStyle(.secondary)
          }
        }
        if !pastTrips.isEmpty {
          VStack(spacing: 10) {
            Button {
              withAnimation(reduceMotion ? nil : .snappy) { showPast.toggle() }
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
      .padding(.horizontal, 16).padding(.top, 12).padding(.bottom, trips.isEmpty ? 40 : 104)
    }
    .overlay(alignment: .bottomTrailing) {
      if !trips.isEmpty {
        FloatingAddButton(label: "New trip") { showingEditor = true }
          .transition(reduceMotion ? .opacity : .scale.combined(with: .opacity))
      }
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
    guard undated != true else { return routeName }
    let f = DateIntervalFormatter()
    f.timeZone = calendar.timeZone
    f.dateTemplate = "MMMd"
    return [f.string(from: start, to: max(start, end)), routeName].filter { !$0.isEmpty }.joined(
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
            CoverView(trip: trip).allowsHitTesting(false)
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
    }.contentShape(.rect(cornerRadius: compact ? 12 : 28))
  }
  private func status(_ t: Trip) -> String {
    if t.undated == true { return String(localized: "Someday") }
    if t.isActive(now) {
      let day = 1 + t.daysTo(now, from: t.start)
      let total = 1 + t.daysTo(t.end, from: t.start)
      return String(localized: "Day \(day) of \(total)")
    }
    let days = t.daysTo(t.start, from: now)
    return days == 1 ? String(localized: "Tomorrow") : String(localized: "In \(days) days")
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
  @ViewState private var undated = false
  @ViewState private var cover: Data?
  @ViewState private var photoItem: PhotosPickerItem?
  @ViewState private var unsplash: CoverPhoto?
  @ViewState private var photoQuery = ""
  @ViewState private var photoChoices: [CoverPhoto] = []
  @ViewState private var photosLoading = false
  @ViewState private var photosError = false
  @ViewState private var showPhotos = false
  @ViewState private var manualSearch = false
  @ViewState private var showLibrary = false
  @ViewState private var showCamera = false
  @ViewState private var showSuggestions = false
  @ViewState private var timeZone = TimeZone.current.identifier
  @ViewState private var latitude: Double?
  @ViewState private var longitude: Double?
  @ViewState private var scene = "coast"
  @StateObject private var searchCompleter = PlaceCompleter()
  @FocusState private var cityFocused: Bool
  @FocusState private var photoFocused: Bool
  @ViewState private var initialized = false
  @ViewState private var places: [Destination] = []
  @ViewState private var inferredTitle: String?
  @ViewState private var inferTitle = true
  @ViewState private var currency = Locale.current.currency?.identifier ?? "USD"
  @ViewState private var currencyChosen = false
  @ViewState private var selecting = false
  @ViewState private var activeDate: Int?
  @ViewState private var headerPinned = false
  private var primary: String { places.first?.name ?? "" }
  private var resolvedTitle: String {
    Trip.editorTitle(title, destinations: places, start: start, undated: undated)
  }
  private var pendingCity: String { city.trimmingCharacters(in: .whitespacesAndNewlines) }
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  private var editing: Bool { existing != nil }
  private var cleanTitle: String { title.trimmingCharacters(in: .whitespacesAndNewlines) }
  private var preview: Trip {
    Trip(
      title: resolvedTitle.isEmpty ? String(localized: "Where to?") : resolvedTitle, city: primary,
      start: start, end: max(start, end), timeZone: timeZone, latitude: latitude,
      longitude: longitude, cover: cover, unsplash: unsplash, scene: scene, undated: undated)
  }

  var body: some View {
    ScrollViewReader { reader in
      ScrollView {
        VStack(alignment: .leading, spacing: 20) {
          hero.padding(.horizontal, -20).id("cover")
          sceneStrip
          if showPhotos { photoSection.transition(.opacity) }
          destination
          dateSection
          HStack {
            ActionLine("coin", 20)
            Text("Trip currency").font(.custom("Tupa-Strong", size: 16))
            Spacer()
            CurrencyButton(
              code: Binding(
                get: { currency },
                set: {
                  currency = $0
                  currencyChosen = true
                }))
          }.padding(.horizontal, 16).padding(.vertical, 8).background(
            .primary.opacity(0.045), in: .rect(cornerRadius: 20))
        }.padding(.horizontal, 20).padding(.bottom, 28)
      }
      .scrollIndicators(.hidden).scrollDismissesKeyboard(.interactively)
      .toolbar(.hidden, for: .navigationBar)
      .onScrollGeometryChange(for: Bool.self) {
        $0.contentOffset.y + $0.contentInsets.top > 110
      } action: { _, pinned in
        withAnimation(reduceMotion ? nil : .smooth(duration: 0.24)) { headerPinned = pinned }
      }
      .overlay(alignment: .top) { editorBar(reader) }
      .ignoresSafeArea(edges: .top)
      .onChange(of: primary) { _, value in
        if !value.isEmpty && !naming && !cityFocused {
          withAnimation(reduceMotion ? nil : .smooth) { reader.scrollTo("cover", anchor: .top) }
        }
      }
      .onChange(of: cityFocused) { _, focused in
        if focused {
          withAnimation(reduceMotion ? nil : .snappy) {
            reader.scrollTo("destination", anchor: .center)
          }
        }
      }
    }
    .onAppear { loadExisting() }
    .task(id: cleanTitle) { await inferPlace(cleanTitle) }
    .task(id: primary) {
      guard !primary.isEmpty else {
        photoChoices = []
        return
      }
      photoQuery = String(primary.split(separator: ",").first ?? "")
      manualSearch = false
      withAnimation(reduceMotion ? nil : .smooth) { showPhotos = true }
      photoChoices = []
    }
    .presentationDragIndicator(.hidden)
    .onChange(of: title) { _, value in
      if value.contains("\n") {
        title = value.replacingOccurrences(of: "\n", with: " ")
        naming = false
      }
    }
    .onChange(of: start) { _, value in if end < value { end = value } }
    .onChange(of: photoItem) { _, item in
      Task {
        if let data = try? await item?.loadTransferable(type: Data.self) {
          cover = data
          unsplash = nil
          showPhotos = false
        }
      }
    }
    .photosPicker(isPresented: $showLibrary, selection: $photoItem, matching: .images)
    .sheet(isPresented: $showCamera) {
      CameraPicker { data in
        if let data {
          cover = data
          unsplash = nil
          showPhotos = false
        }
      }.ignoresSafeArea()
    }
  }

  private var destination: some View {
    VStack(alignment: .leading, spacing: 11) {
      sectionHeading("DESTINATIONS")
      ForEach(places) { place in
        HStack(spacing: 12) {
          ActionLine(place.id == places.first?.id ? "flag" : "pin", 19)
          VStack(alignment: .leading, spacing: 2) {
            Text(place.shortName).font(.custom("Tupa-Strong", size: 16))
            if !place.subtitle.isEmpty {
              Text(place.subtitle).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
          }
          Spacer()
          Menu {
            if place.id != places.first?.id {
              Button("Make first stop", systemImage: "flag") {
                update([place] + places.filter { $0.id != place.id })
              }
            }
            Button("Remove", systemImage: "trash", role: .destructive) {
              update(places.filter { $0.id != place.id })
            }
          } label: {
            ActionLine("more", 20).frame(width: 44, height: 44)
          }.accessibilityLabel("Options for \(place.name)")
        }.padding(.leading, 14).padding(.trailing, 4).padding(.vertical, 5).background(
          .primary.opacity(0.05), in: .rect(cornerRadius: 16))
      }

      HStack(spacing: 12) {
        ActionLine("pin", 18).foregroundStyle(.secondary)
        TextField(places.isEmpty ? "City, region, or country" : "Add another stop", text: $city)
          .font(.custom("Tupa-Text", size: 16)).textInputAutocapitalization(.words)
          .autocorrectionDisabled().focused($cityFocused).submitLabel(.search)
          .onChange(of: city) { _, value in
            if cityFocused { searchCompleter.search(value) }
            showSuggestions = cityFocused && !value.isEmpty
          }
          .onChange(of: cityFocused) { _, focused in showSuggestions = focused && !city.isEmpty }
          .onSubmit { Task { await resolveTyped() } }
        if selecting {
          ProgressView()
        } else if !city.isEmpty {
          Button("Add destination", systemImage: "plus.circle") { Task { await resolveTyped() } }
            .labelStyle(.iconOnly)
        }
      }.tupaField().id("destination")
      if showSuggestions && !searchCompleter.results.isEmpty {
        VStack(spacing: 0) {
          ForEach(Array(searchCompleter.results.prefix(5).enumerated()), id: \.offset) {
            _, result in
            Button {
              Task { await select(result) }
            } label: {
              HStack(spacing: 12) {
                Glyph("place", 21)
                VStack(alignment: .leading, spacing: 3) {
                  Text(result.title).font(.custom("Tupa-Strong", size: 15)).foregroundStyle(
                    .primary)
                  let subtitle = Destination.compact(result.subtitle, subtitle: true)
                  if !subtitle.isEmpty {
                    Text(subtitle).font(.custom("Tupa-Text", size: 13)).foregroundStyle(
                      .secondary)
                  }
                }
                Spacer()
                ActionLine("arrowRight", 15).foregroundStyle(.tertiary)
              }.padding(.horizontal, 15).padding(.vertical, 12).contentShape(Rectangle())
            }.buttonStyle(.plain)
            if result.title != searchCompleter.results.prefix(5).last?.title {
              Divider().padding(.leading, 48)
            }
          }
        }.background(.regularMaterial, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
          .overlay(RoundedRectangle(cornerRadius: 18).strokeBorder(.primary.opacity(0.06)))
      }
      if latitude != nil {
        Label(
          TimeZone(identifier: timeZone)?.localizedName(for: .generic, locale: .current)
            ?? timeZone, systemImage: "clock"
        )
        .font(.custom("Tupa-Text", size: 12)).foregroundStyle(.secondary).padding(.leading, 3)
      }
    }
  }

  private let scenes = ["coast", "city", "mountains", "countryside", "desert", "snow", "tropics"]
  @FocusState private var naming: Bool

  private var sceneStrip: some View {
    ScrollView(.horizontal) {
      HStack(spacing: 10) {
        ForEach(scenes, id: \.self) { option in
          let selected = scene == option && cover == nil && unsplash == nil
          Button {
            withAnimation(reduceMotion ? nil : .smooth(duration: 0.42)) {
              scene = option
              cover = nil
              unsplash = nil
              photoItem = nil
              showPhotos = false
            }
          } label: {
            ZStack {
              ForEach(
                ["sky", "air", "far", "middle"]
                  + (option == "coast" ? ["beacon", "land"] : ["land"]), id: \.self
              ) { layer in
                Image(option + "-wide-" + layer).resizable().scaledToFill().frame(
                  width: 70, height: 48)
              }
            }.clipShape(.rect(cornerRadius: 13))
              .overlay {
                if selected {
                  Image(systemName: "checkmark.circle.fill").symbolRenderingMode(.palette)
                    .foregroundStyle(.black, .white).font(.title3).transition(
                      .scale.combined(with: .opacity))
                }
              }
          }.buttonStyle(.plain).accessibilityLabel(option.capitalized)
            .accessibilityAddTraits(selected ? .isSelected : [])
        }
      }
    }.scrollIndicators(.hidden).scrollClipDisabled()
  }

  private func editorBar(_ reader: ScrollViewProxy) -> some View {
    HStack(spacing: 12) {
      Button { dismiss() } label: {
        ActionLine("close", 21).frame(width: 30, height: 30)
      }.buttonStyle(.glass).buttonBorderShape(.circle).accessibilityLabel("Cancel")
      Group {
        if headerPinned && !resolvedTitle.isEmpty {
          Text(verbatim: resolvedTitle)
        } else {
          Text(editing ? "Edit trip" : "New trip")
        }
      }
      .font(.custom("Tupa-Strong", size: 17)).lineLimit(1).truncationMode(.tail)
      .contentTransition(.opacity).frame(maxWidth: .infinity)
      Button {
        if pendingCity.isEmpty {
          if resolvedTitle.isEmpty {
            withAnimation(reduceMotion ? nil : .smooth) { reader.scrollTo("cover", anchor: .top) }
            naming = true
          } else {
            save()
          }
        } else {
          Task {
            await resolveTyped()
            if pendingCity.isEmpty { save() }
          }
        }
      } label: {
        Group {
          if selecting { ProgressView().tint(.black) }
          else { ActionLine("check", 21).foregroundStyle(.black) }
        }.frame(width: 30, height: 30)
      }
      .buttonStyle(.glassProminent).buttonBorderShape(.circle).tint(.white)
      .disabled(selecting).accessibilityLabel(editing ? "Save" : "Create")
    }
    .foregroundStyle(.white).environment(\.colorScheme, .dark)
    .padding(.horizontal, 20).padding(.top, 18).padding(.bottom, 12)
    .background {
      if headerPinned {
        Rectangle().fill(.ultraThinMaterial).environment(\.colorScheme, .dark)
          .mask(LinearGradient(stops: [.init(color: .white, location: 0.78), .init(color: .clear, location: 1)], startPoint: .top, endPoint: .bottom))
          .padding(.bottom, -16).allowsHitTesting(false).transition(.opacity)
      }
    }
  }

  private var hero: some View {
    VStack(spacing: 0) {
      Spacer(minLength: 126)
      HStack(alignment: .center, spacing: 12) {
        VStack(alignment: .leading, spacing: 4) {
          HStack(spacing: 6) {
            ActionLine("edit", 14)
            Text("Trip name").textCase(.uppercase).tracking(1).font(.custom("Tupa-Strong", size: 11))
          }.foregroundStyle(.white.opacity(0.9)).accessibilityHidden(true)
          TextField(
            "Trip name", text: $title,
            prompt: (resolvedTitle.isEmpty ? Text("Name your trip") : Text(verbatim: resolvedTitle))
              .foregroundColor(.white.opacity(0.94)), axis: .vertical
          )
          .font(.custom("Tupa-Display", size: resolvedTitle.count > 16 ? 29 : 35))
          .lineLimit(1...3).focused($naming).submitLabel(.done).tint(.white)
          .accessibilityValue(Text(verbatim: resolvedTitle))
        }
        .frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
        .onTapGesture { naming = true }
        .shadow(color: .black.opacity(0.24), radius: 4, y: 1)
        Menu {
          Button("Photo library", systemImage: "photo") { showLibrary = true }
          if UIImagePickerController.isSourceTypeAvailable(.camera) {
            Button("Camera", systemImage: "camera") { showCamera = true }
          }
          Button("Unsplash", systemImage: "magnifyingglass") {
            openUnsplash()
          }
        } label: {
          ActionLine("camera", 22).frame(width: 30, height: 30)
        }
        .buttonStyle(.glass).buttonBorderShape(.circle).accessibilityLabel("Cover photo")
      }
      if !undated {
        Text(
          (start..<max(start.addingTimeInterval(1), end)).formatted(
            .interval.month(.abbreviated).day())
        )
        .font(.custom("Tupa-Strong", size: 14)).frame(maxWidth: .infinity, alignment: .leading)
        .padding(.top, 6)
      }
    }.padding(.horizontal, 20).padding(.top, 18).padding(.bottom, 24).frame(minHeight: 290)
      .foregroundStyle(.white).environment(\.colorScheme, .dark)
      .background {
        CoverView(trip: preview).allowsHitTesting(false).id(unsplash?.id ?? (cover == nil ? scene : "photo"))
          .transition(.opacity)
          .overlay(
            LinearGradient(
              colors: [.black.opacity(0.34), .clear, .black.opacity(0.67)], startPoint: .top,
              endPoint: .bottom))
      }
  }

  private var dateSection: some View {
    VStack(alignment: .leading, spacing: 11) {
      HStack(alignment: .firstTextBaseline) {
        sectionHeading("WHEN")
        Spacer()
        Button {
          withAnimation(reduceMotion ? nil : .snappy) { undated.toggle() }
        } label: {
          Text(undated ? "Add dates" : "Not sure yet").font(.custom("Tupa-Strong", size: 13))
            .foregroundStyle(.tint)
        }.buttonStyle(.plain)
      }
      if undated {
        HStack(spacing: 12) {
          ActionLine("calendar", 20)
          VStack(alignment: .leading, spacing: 2) {
            Text("Dates are flexible").font(.custom("Tupa-Strong", size: 15))
            Text("You can add them whenever plans take shape.").font(.custom("Tupa-Text", size: 12))
              .foregroundStyle(.secondary)
          }
          Spacer()
        }.padding(16).background(.regularMaterial, in: RoundedRectangle(cornerRadius: 18))
      } else {
        HStack(spacing: 6) {
          dateTile(0, "Arrive", start)
          ActionLine("arrowRight", 16).foregroundStyle(.secondary)
          dateTile(1, "Leave", end)
        }
        if let activeDate {
          DatePicker(
            activeDate == 0 ? "Arrive" : "Leave", selection: activeDate == 0 ? $start : $end,
            in: (activeDate == 0 ? Date.distantPast : start)..., displayedComponents: .date
          )
          .datePickerStyle(.graphical).id(activeDate).transition(.opacity)
        }
        if end > start {
          let nights = max(
            1, Calendar.current.dateComponents([.day], from: start, to: end).day ?? 1)
          Text("\(nights) nights").font(.custom("Tupa-Text", size: 12))
            .foregroundStyle(.secondary).padding(.leading, 4)
        }
      }
    }
  }

  private func openUnsplash() {
    naming = false
    cityFocused = false
    withAnimation(reduceMotion ? nil : .smooth) {
      manualSearch = true
      showPhotos = true
    }
    photoFocused = true
  }

  private var photoSection: some View {
    VStack(alignment: .leading, spacing: 11) {
      HStack {
        Text(manualSearch ? "Unsplash" : "\(photoQuery) · Unsplash").font(
          .custom("Tupa-Strong", size: 14)
        ).lineLimit(1)
        if !manualSearch {
          Button {
            openUnsplash()
          } label: {
            ActionLine("search", 16).frame(width: 44, height: 44)
          }.accessibilityLabel("Search photos")
        }
        Spacer()
        Button("Done") { withAnimation(reduceMotion ? nil : .smooth) { showPhotos = false } }
      }
      Group {
        if manualSearch {
          TextField("Search photos", text: $photoQuery)
            .font(.custom("Tupa-Text", size: 15)).textInputAutocapitalization(.words)
            .autocorrectionDisabled()
            .focused($photoFocused).tupaField()
        }
        if photosLoading {
          ProgressView("Finding photos…").font(.custom("Tupa-Text", size: 13)).frame(
            maxWidth: .infinity, alignment: .leading)
        } else if photosError {
          Text("Photo search is unavailable. Try again shortly.").font(
            .custom("Tupa-Text", size: 13)
          ).foregroundStyle(.secondary)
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
                      RoundedRectangle(cornerRadius: 13).fill(.secondary.opacity(0.14)).overlay(
                        ProgressView())
                    }
                    .frame(width: 132, height: 92).clipShape(RoundedRectangle(cornerRadius: 13))
                    if unsplash?.id == photo.id {
                      Image(systemName: "checkmark.circle.fill").font(.title3).foregroundStyle(
                        .white
                      ).shadow(radius: 4).padding(7)
                    }
                  }.overlay(RoundedRectangle(cornerRadius: 13).strokeBorder(.white.opacity(0.35)))
                }.buttonStyle(.plain).accessibilityLabel("Choose photo by \(photo.author)")
              }
            }
          }.scrollIndicators(.hidden)
          if let selected = unsplash {
            Text("Photo by \(selected.author) on Unsplash").font(.custom("Tupa-Text", size: 12))
              .foregroundStyle(.secondary)
          }
        } else if photoQuery.count >= 2 {
          Text("No photos found for that search.").font(.custom("Tupa-Text", size: 13))
            .foregroundStyle(.secondary)
        }
      }
    }.task(id: photoQuery) { await searchPhotos(photoQuery) }
  }

  private func sectionHeading(_ title: LocalizedStringKey) -> some View {
    VStack(alignment: .leading, spacing: 3) {
      Text(title).font(.custom("Tupa-Strong", size: 11)).tracking(1.2).foregroundStyle(.secondary)

    }
  }

  private func dateTile(_ index: Int, _ label: LocalizedStringKey, _ value: Date) -> some View {
    Button {
      withAnimation(reduceMotion ? nil : .smooth) { activeDate = activeDate == index ? nil : index }
    } label: {
      VStack(alignment: .leading, spacing: 6) {
        HStack(spacing: 6) {
          ActionLine("calendar", 15)
          Text(label).font(.custom("Tupa-Strong", size: 13))
        }.foregroundStyle(.secondary)
        Text(value, format: .dateTime.month(.abbreviated).day()).font(
          .custom("Tupa-Display", size: 24))
        Text(value, format: .dateTime.weekday(.wide).year()).font(.caption).foregroundStyle(
          .secondary)
      }.frame(maxWidth: .infinity, alignment: .leading).padding(15)
        .background(
          activeDate == index ? Color.accentColor.opacity(0.13) : Color.primary.opacity(0.05),
          in: .rect(cornerRadius: 20))
    }.buttonStyle(.plain).accessibilityAddTraits(activeDate == index ? .isSelected : [])
  }

  private func loadExisting() {
    guard !initialized else { return }
    initialized = true
    guard let trip = existing else { return }
    title = trip.title
    places = trip.places
    inferTitle = false
    currency = trip.currency
    currencyChosen = true
    start = day(trip.start, from: trip.calendar, to: .current)
    end = day(trip.end, from: trip.calendar, to: .current)
    undated = trip.undated == true
    cover = trip.cover
    unsplash = trip.unsplash
    timeZone = trip.timeZone
    latitude = trip.latitude
    longitude = trip.longitude
    scene = trip.scene ?? "coast"
    photoQuery = ""
  }

  private func day(_ value: Date, from source: Calendar, to target: Calendar) -> Date {
    target.date(from: source.dateComponents([.year, .month, .day], from: value)) ?? value
  }

  private func save() {
    let name = resolvedTitle
    guard !name.isEmpty else { return }
    let endDate = day(max(start, end), from: .current, to: preview.calendar)
    let arrival = day(start, from: .current, to: preview.calendar)
    if let existing, let index = trips.firstIndex(where: { $0.id == existing.id }) {
      var updated = existing
      updated.title = name
      updated.city = primary
      updated.destinations = places
      updated.currency = currency
      updated.start = arrival
      updated.end = endDate
      updated.undated = undated
      updated.timeZone = timeZone
      updated.latitude = latitude
      updated.longitude = longitude
      if updated.cover != cover { updated.coverFile = nil }
      updated.cover = cover
      updated.unsplash = unsplash
      updated.scene = scene
      trips[index] = updated
    } else {
      trips.append(
        Trip(
          title: name, city: primary, start: arrival, end: endDate,
          timeZone: timeZone, latitude: latitude, longitude: longitude, cover: cover,
          travelers: [Traveler(name: profile.name, emoji: profile.emoji, photo: profile.photo)],
          currency: currency, unsplash: unsplash, scene: scene, undated: undated,
          destinations: places))
    }
    dismiss()
  }

  private func update(_ next: [Destination], inferred: String? = nil) {
    let changed = next.first != places.first
    withAnimation(reduceMotion ? nil : .smooth) {
      inferTitle = inferred != nil
      inferredTitle = inferred
      places = next
      if changed {
        let first = next.first
        latitude = first?.latitude
        longitude = first?.longitude
        timeZone = first?.zone ?? TimeZone.current.identifier
        if !currencyChosen {
          currency = first?.currency ?? Locale.current.currency?.identifier ?? "USD"
        }
        if first == nil { showPhotos = false }
      }
    }
  }

  private func place(_ name: String, _ detail: String, _ item: MKMapItem?) -> Destination {
    let coord = item?.location.coordinate
    let currency =
      item?.addressRepresentations?.region.map {
        Locale(identifier: "en_" + $0.identifier).currency?.identifier
      } ?? nil
    return Destination(
      name: name, detail: detail, country: item?.addressRepresentations?.region?.identifier,
      zone: item?.timeZone?.identifier, latitude: coord?.latitude,
      longitude: coord?.longitude, currency: currency)
  }

  private func append(_ place: Destination) {
    if !places.contains(where: {
      $0.name.localizedCaseInsensitiveCompare(place.name) == .orderedSame
        && $0.detail == place.detail
    }) {
      update(places + [place])
    }
    city = ""
    cityFocused = false
    showSuggestions = false
    searchCompleter.results = []
  }

  @MainActor private func inferPlace(_ input: String) async {
    guard inferTitle, !editing, city.isEmpty, places.isEmpty || inferredTitle != nil else { return }
    if inferredTitle != nil && input != inferredTitle {
      update([], inferred: input)
    }
    guard (2...48).contains(input.count), input.split(separator: " ").count <= 5 else { return }
    do {
      try await Task.sleep(for: .milliseconds(650))
      let request = MKLocalSearch.Request()
      request.naturalLanguageQuery = input
      request.resultTypes = .address
      let results = try await MKLocalSearch(request: request).start().mapItems
      guard !Task.isCancelled, cleanTitle == input, inferTitle, city.isEmpty,
        let match = results.first(where: {
          $0.name?.localizedCaseInsensitiveCompare(input) == .orderedSame
        })
      else { return }
      update([place(match.name ?? input, "", match)], inferred: input)
    } catch {}
  }

  @MainActor private func resolveTyped() async {
    let input = city.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !input.isEmpty, !selecting else { return }
    selecting = true
    defer { selecting = false }
    let request = MKLocalSearch.Request()
    request.naturalLanguageQuery = input
    request.resultTypes = .address
    let item = try? await MKLocalSearch(request: request).start().mapItems.first
    guard input == city.trimmingCharacters(in: .whitespacesAndNewlines) else { return }
    append(place(input, "", item))
  }

  @MainActor private func select(_ result: MKLocalSearchCompletion) async {
    guard !selecting else { return }
    selecting = true
    defer { selecting = false }
    let input = city
    let request = MKLocalSearch.Request(completion: result)
    let item = try? await MKLocalSearch(request: request).start().mapItems.first
    guard input == city else { return }
    append(place(result.title, result.subtitle, item))
  }

  @MainActor private func searchPhotos(_ input: String) async {
    let query = input.trimmingCharacters(in: .whitespacesAndNewlines)
    guard query.isEmpty || query.count >= 2 || !manualSearch else {
      photoChoices = []
      photosLoading = false
      photosError = false
      return
    }
    photosLoading = true
    photosError = false
    do {
      try await Task.sleep(for: .milliseconds(450))
      guard query == photoQuery.trimmingCharacters(in: .whitespacesAndNewlines) else { return }
      let found = try await CoverPhotoService.search(query.isEmpty ? "travel landscape" : query)
      try Task.checkCancellation()
      guard query == photoQuery.trimmingCharacters(in: .whitespacesAndNewlines) else { return }
      photoChoices = found
    } catch {
      guard !Task.isCancelled else { return }
      if query == photoQuery.trimmingCharacters(in: .whitespacesAndNewlines) { photosError = true }
    }
    photosLoading = false
  }

  private func choose(_ photo: CoverPhoto) {
    withAnimation(reduceMotion ? nil : .smooth) { showPhotos = false }
    unsplash = photo
    cover = nil
    photoItem = nil
    Task { await CoverPhotoService.track(photo) }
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
