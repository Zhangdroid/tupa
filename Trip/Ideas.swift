import SwiftUI

struct IdeasView: View {
  @Binding var trip: Trip
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @ViewState private var openID: UUID?
  @ViewState private var chosen = Date()
  @Environment(\.tripNow) private var now
  private var motion: Animation? { reduceMotion ? nil : .smooth(duration: 0.38) }
  @ViewState private var confirmation: String?

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 18) {
        HStack(alignment: .firstTextBaseline) {
          Glyph("ideas", 28)
          Text("Ideas").font(.custom("Tupa-Display", size: 28))
          Spacer()
          Text("\(trip.ideas.count)").foregroundStyle(.secondary)
        }
        if trip.ideas.isEmpty {
          ContentUnavailableView(
            "No ideas yet", systemImage: "sparkles",
            description: Text(
              "Save places and activities here, then add them to a day of your trip."))
        } else {
          ForEach(trip.ideas) { idea in
            IdeaCard(idea: idea, area: Destination.compact(trip.city), open: openID == idea.id) {
              if openID != idea.id { chosen = proposed(idea) }
              withAnimation(motion) { openID = openID == idea.id ? nil : idea.id }
            } panel: {
              schedulePanel(idea)
            }
          }
        }
      }.padding().padding(.bottom, 88)
    }
    .environment(\.timeZone, trip.calendar.timeZone)
    .overlay(alignment: .top) {
      if let confirmation {
        Label(confirmation, systemImage: "checkmark.circle.fill")
          .font(.subheadline).padding(14).glassEffect(.regular, in: .capsule)
          .allowsHitTesting(false).transition(.opacity)
      }
    }.task(id: confirmation) {
      guard confirmation != nil else { return }
      do {
        try await Task.sleep(for: .seconds(2))
        withAnimation(motion) { confirmation = nil }
      } catch {}
    }
  }

  private var allowedDays: ClosedRange<Date> {
    let cal = trip.calendar
    let first = cal.startOfDay(for: trip.start)
    let end = cal.startOfDay(for: max(trip.end, trip.start))
    return first...(cal.date(byAdding: .day, value: 1, to: end)?.addingTimeInterval(-1) ?? end)
  }

  private func proposed(_ idea: Stop) -> Date {
    let cal = trip.calendar
    let base =
      allowedDays.contains(idea.date) ? idea.date : allowedDays.contains(now) ? now : trip.start
    let hour = cal.component(.hour, from: idea.date)
    return cal.date(
      bySettingHour: hour == 0 ? 10 : hour, minute: cal.component(.minute, from: idea.date),
      second: 0, of: base) ?? base
  }

  private func schedulePanel(_ idea: Stop) -> some View {
    VStack(alignment: .leading, spacing: 12) {
      Divider()
      if trip.undated == true {
        Text("Add trip dates before scheduling an idea.").font(.footnote).foregroundStyle(
          .secondary)
      } else {
        DatePicker(selection: $chosen, in: allowedDays, displayedComponents: .date) {
          Label {
            Text("Day")
          } icon: {
            ActionLine("calendar", 18)
          }
        }
        DatePicker(selection: $chosen, displayedComponents: .hourAndMinute) {
          Label {
            Text("Time")
          } icon: {
            ActionLine("clock", 18)
          }
        }
        let count = trip.items.filter { trip.calendar.isDate($0.date, inSameDayAs: chosen) }.count
        HStack(spacing: 8) {
          Text(count == 0 ? "Open day" : count == 1 ? "1 other plan" : "\(count) other plans")
            .font(.custom("Tupa-Text", size: 13)).foregroundStyle(.secondary)
          Spacer()
          Button {
            schedule(idea)
          } label: {
            HStack(spacing: 6) {
              ActionLine("check", 16)
              Text("Add to plan").font(.custom("Tupa-Strong", size: 15))
            }
            .padding(.horizontal, 16).frame(minHeight: 44).foregroundStyle(.black.opacity(0.85))
            .background(.white.opacity(0.92), in: .capsule)
          }.buttonStyle(.plain).disabled(!allowedDays.contains(chosen))
        }
      }
    }.font(.custom("Tupa-Strong", size: 16)).padding(.bottom, 10)
  }

  private func schedule(_ idea: Stop) {
    guard let index = trip.ideas.firstIndex(where: { $0.id == idea.id }),
      allowedDays.contains(chosen)
    else { return }
    var planned = idea
    planned.date = chosen
    if let end = idea.end {
      planned.end = chosen.addingTimeInterval(max(0, end.timeIntervalSince(idea.date)))
    }
    planned.status = "Planned"
    withAnimation(motion) {
      trip.ideas.remove(at: index)
      if !trip.items.contains(where: { $0.id == planned.id }) { trip.items.append(planned) }
      openID = nil
      confirmation = "\(idea.title) · \(trip.local(chosen,day:true))"
    }
  }
}

/// One idea, with what helps decide on it: a photo, a short introduction and the place on a map.
private struct IdeaCard<Panel: View>: View {
  let idea: Stop
  /// The trip's city, to search near when the idea has no address of its own.
  let area: String
  let open: Bool
  let toggle: () -> Void
  @ViewBuilder let panel: () -> Panel
  @AppStorage("showLandmarkPhotos") private var lookups = true
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.openURL) private var openURL
  @ViewState private var visible = false
  @ViewState private var loaded: LandmarkQuery?
  @ViewState private var photo: LandmarkImage?
  @ViewState private var bitmap: UIImage?
  @ViewState private var summary: LandmarkSummary?
  @ViewState private var expanded = false
  @ViewState private var truncates = false
  @ViewState private var shownHeight: CGFloat = 0
  @ViewState private var fullHeight: CGFloat = 0
  private var motion: Animation? { reduceMotion ? nil : .smooth(duration: 0.34) }

  private var query: LandmarkQuery? {
    guard lookups, !["flight", "train", "transport", "transit"].contains(idea.kind.lowercased())
    else { return nil }
    return LandmarkQuery(title: idea.title, latitude: idea.latitude, longitude: idea.longitude)
  }
  private var current: Bool { query != nil && loaded == query }
  /// Notes and journeys are not places to look up on a map.
  private var mappable: Bool {
    !["note", "flight", "train", "transport", "transit"].contains(idea.kind.lowercased())
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if current, let photo, let bitmap {
        Link(destination: photo.source) {
          Color.clear.frame(height: 172).overlay {
            Image(uiImage: bitmap).resizable().scaledToFill()
          }.clipped().contentShape(Rectangle())
        }.accessibilityLabel("Photo of \(idea.title) on Wikimedia Commons")
          .transition(.opacity)
      }
      VStack(alignment: .leading, spacing: 0) {
        header
        if current, let summary { introduction(summary).transition(.opacity) }
        if !idea.notes.isEmpty {
          Text(idea.notes).font(.custom("Tupa-Text", size: 15)).lineSpacing(2)
            .fixedSize(horizontal: false, vertical: true).padding(.bottom, 10)
        }
        if mappable { maps }
        if current, photo != nil || summary != nil {
          LandmarkCredits(photo: photo, summary: summary).transition(.opacity)
        }
        if open { panel().transition(.opacity) }
      }.padding(.horizontal, 16).padding(.vertical, 6)
    }
    .skySurface(24).clipShape(.rect(cornerRadius: 24))
    .onScrollVisibilityChange(threshold: 0.05) { visible = $0 }
    .task(id: visible ? query : nil) {
      guard visible, let query, loaded != query else { return }
      try? await Task.sleep(for: .milliseconds(200))
      guard !Task.isCancelled else { return }
      async let text = LandmarkLibrary.shared.summary(query)
      let picture = await LandmarkLibrary.shared.photo(query)
      var prepared: UIImage?
      if let picture, let image = UIImage(data: picture.data) {
        prepared = await image.byPreparingThumbnail(ofSize: CGSize(width: 960, height: 960)) ?? image
      }
      let intro = await text
      guard !Task.isCancelled else { return }
      withAnimation(motion) {
        photo = prepared == nil ? nil : picture
        bitmap = prepared
        summary = intro
        loaded = query
      }
    }
  }

  private var header: some View {
    HStack(spacing: 12) {
      Glyph(idea.kind, 26)
      VStack(alignment: .leading, spacing: 3) {
        Text(idea.title).font(.headline).lineLimit(3)
        if !idea.location.isEmpty {
          Text(Destination.cardAddress(idea.location)).font(.caption).foregroundStyle(.secondary)
            .lineLimit(1)
        }
      }
      Spacer(minLength: 4)
      Button(action: toggle) {
        HStack(spacing: 5) {
          ActionLine(open ? "up" : "calendar", 17)
          if !open { Text("Schedule").font(.custom("Tupa-Strong", size: 14)) }
        }.frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
      }.buttonStyle(.plain).foregroundStyle(.white.opacity(0.88))
        .accessibilityLabel(open ? "Close" : "Schedule")
    }.padding(.vertical, 8)
  }

  private func introduction(_ summary: LandmarkSummary) -> some View {
    Button {
      guard truncates || expanded else { return }
      withAnimation(motion) { expanded.toggle() }
    } label: {
      VStack(alignment: .leading, spacing: 4) {
        Text(summary.text).font(.custom("Tupa-Text", size: 15)).lineSpacing(2)
          .foregroundStyle(.primary.opacity(0.86)).multilineTextAlignment(.leading)
          .lineLimit(expanded ? nil : 4)
          .frame(maxWidth: .infinity, alignment: .leading)
          .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height in
            shownHeight = height
            if !expanded { truncates = fullHeight > height + 1 }
          }
          .background(alignment: .top) {
            Text(summary.text).font(.custom("Tupa-Text", size: 15)).lineSpacing(2)
              .fixedSize(horizontal: false, vertical: true).hidden()
              .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height in
                fullHeight = height
                if !expanded { truncates = height > shownHeight + 1 }
              }
              .accessibilityHidden(true)
          }
        if truncates {
          HStack(spacing: 4) {
            Group { if expanded { Text("Less") } else { Text("More") } }
              .font(.custom("Tupa-Strong", size: 13))
            ActionLine(expanded ? "up" : "down", 13)
          }.foregroundStyle(.secondary)
        }
      }.frame(minHeight: 44).contentShape(Rectangle())
    }.buttonStyle(.plain).padding(.bottom, 6)
      .accessibilityLabel(Text(summary.text))
      .accessibilityHint(
        !truncates ? Text(verbatim: "") : expanded ? Text("Shows less.") : Text("Shows the full introduction."))
      .accessibilityRemoveTraits(truncates ? [] : .isButton)
  }

  private var maps: some View {
    HStack(spacing: 8) {
      mapButton("Apple Maps", label: "Open \(idea.title) in Apple Maps", url: appleMaps)
      mapButton("Google Maps", label: "Open \(idea.title) in Google Maps", url: googleMaps)
      Spacer(minLength: 0)
    }.padding(.bottom, 10)
  }

  private func mapButton(_ title: LocalizedStringKey, label: LocalizedStringKey, url: URL?)
    -> some View
  {
    Button {
      if let url { openURL(url) }
    } label: {
      HStack(spacing: 5) {
        ActionLine("pin", 15)
        Text(title).font(.custom("Tupa-Strong", size: 13)).lineLimit(1)
      }.frame(minHeight: 30)
    }.buttonStyle(.glass).disabled(url == nil).accessibilityLabel(Text(label))
  }

  /// What a maps search should look for: the place, and where, when there are no coordinates.
  private var searchText: String {
    let place = idea.location.isEmpty ? area : idea.location
    let title = idea.title.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !place.isEmpty, !title.isEmpty, !place.localizedCaseInsensitiveContains(title) else {
      return title.isEmpty ? place : title
    }
    return title + ", " + place
  }

  private var coordinate: String? {
    guard let lat = idea.latitude, let lon = idea.longitude else { return nil }
    return "\(lat),\(lon)"
  }

  /// Apple Maps searches for the name near the idea, so the place card shows ratings and reviews.
  private var appleMaps: URL? {
    var url = URLComponents(string: "https://maps.apple.com/")
    if let coordinate, !idea.title.isEmpty {
      url?.queryItems = [.init(name: "q", value: idea.title), .init(name: "sll", value: coordinate)]
    } else {
      guard !searchText.isEmpty else { return nil }
      url?.queryItems = [.init(name: "q", value: searchText)]
    }
    return url?.url
  }

  private var googleMaps: URL? {
    var url = URLComponents(string: "https://www.google.com/maps/search/")
    guard let query = searchText.isEmpty ? coordinate : searchText else { return nil }
    url?.queryItems = [.init(name: "api", value: "1"), .init(name: "query", value: query)]
    return url?.url
  }
}
