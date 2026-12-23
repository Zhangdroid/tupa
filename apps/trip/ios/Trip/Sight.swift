import SwiftUI
import TripCore
import TupaAppUI
import TupaTokens
import TupaUI
import TupaWorld

extension Session {
  /// Only things to see. A dinner is not the temple beside it, even when it has its name.
  func sight(of stop: Stop, near places: [TripDestination]) async -> WorldLandmark? {
    guard stop.kind == .activity, preferences[.sights] == nil else { return nil }
    if isDemo { return sampleSight(stop.title, language: t.language) }
    var point: Positions.Point?
    if let latitude = stop.details.latitude, let longitude = stop.details.longitude {
      point = .init(latitude: latitude, longitude: longitude)
    } else if let one = Unplaced(stop) {
      point = await Spots.shared.find(one, near: places, in: stop.timeZone)
    }
    guard let point else { return nil }
    return await world.landmark(
      stop.title, latitude: point.latitude, longitude: point.longitude, language: t.language)
  }

  /// An idea often has no position, so the map of the phone looks for it first.
  func sight(of idea: Idea, near places: [TripDestination], in zone: TimeZone) async
    -> WorldLandmark?
  {
    guard idea.kind == .activity, preferences[.sights] == nil else { return nil }
    if isDemo { return sampleSight(idea.name, language: t.language) }
    var point: Positions.Point?
    if let latitude = idea.latitude, let longitude = idea.longitude {
      point = .init(latitude: latitude, longitude: longitude)
    } else {
      let one = Unplaced(id: idea.id, name: idea.name, loose: true)
      point = await Spots.shared.find(one, near: places, in: zone)
    }
    guard let found = point else { return nil }
    return await world.landmark(
      idea.name, latitude: found.latitude, longitude: found.longitude, language: t.language)
  }
}

extension EnvironmentValues {
  /// Where the trip goes, to find the sights that have only a name.
  @Entry var destinations: [TripDestination] = []
}

/// The sign of a plan: a photo of the sight when there is one, or the icon of its kind.
struct StopMark: View {
  let stop: Stop
  var side: CGFloat = 48
  @Environment(Session.self) private var session
  @Environment(\.destinations) private var destinations
  // A long trip looks up only the days someone reads.
  @State private var seen = false
  @State private var photo: WorldLandmark.Photo?

  var body: some View {
    ZStack {
      TupaIconView(stop.kind.icon).frame(width: 26, height: 26)
        .opacity(photo == nil ? 1 : 0)
      if let photo {
        WebPicture(photo.smallUrl).frame(width: side, height: side)
          .background(.field)
          .clipShape(.rect(cornerRadius: 14, style: .continuous))
          .transition(.scale(scale: 0.9).combined(with: .opacity))
      }
    }
    .frame(width: side, height: side)
    .animation(.easeOut(duration: 0.4), value: photo)
    .onScrollVisibilityChange(threshold: 0.01) { if $0 { seen = true } }
    .task(id: seen ? stop.title : nil) {
      if seen { photo = await session.sight(of: stop, near: destinations)?.photo }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(t("kind.\(stop.kind.rawValue)"))
  }
}

/// The sight a plan goes to: its photo, a few lines about it, and whom to thank for both.
struct SightView: View {
  let stop: Stop
  @Environment(Session.self) private var session
  @Environment(\.destinations) private var destinations
  @State private var sight: WorldLandmark?

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      if let sight, sight.photo != nil || sight.summary != nil {
        if let photo = sight.photo {
          WebPicture(photo.url).aspectRatio(16 / 9, contentMode: .fit)
            .background(.field)
            .clipShape(.rect(cornerRadius: 18, style: .continuous))
        }
        if let summary = sight.summary {
          Introduction(text: summary.text)
        }
        SightCredit(sight: sight)
      }
    }
    .animation(TupaTokens.Motion.morph, value: sight)
    .task(id: stop.title) { sight = await session.sight(of: stop, near: destinations) }
  }
}

/// Whom to thank for the photo and the text.
struct SightCredit: View {
  let sight: WorldLandmark
  var body: some View {
    Text(credit).font(tupaFont(13, relativeTo: .caption)).foregroundStyle(.muted).tint(.muted)
  }

  private var credit: AttributedString {
    func link(_ text: String, _ address: URL) -> AttributedString {
      var part = AttributedString(text)
      part.link = address
      part.underlineStyle = .single
      return part
    }
    var line = AttributedString()
    if let photo = sight.photo {
      for piece in t.pieces("stop.photoCredit", ["author": photo.author, "license": photo.license])
      {
        switch piece {
        case .text(let text): line += AttributedString(text)
        case .tag(let name, let text):
          line += link(text, name == "person" ? photo.sourceUrl : photo.licenseUrl)
        }
      }
    }
    if let summary = sight.summary {
      if sight.photo != nil { line += AttributedString(" · ") }
      line += link(t("stop.wikipedia"), summary.url)
    }
    return line
  }
}

/// Turns the photos of sights off. The server looks them up elsewhere, by where someone goes.
struct SightsSection: View {
  var body: some View {
    SettingRow(Text(t("sights.label")), detail: Text(t("sights.detail")), icon: .photo) {
      Toggle(
        t("sights.label"),
        isOn: Binding(
          get: { preferences[.sights] == nil },
          set: { preferences[.sights] = $0 ? nil : "hidden" })
      )
      // The knob is always white, so in dark mode it would vanish on the color of the ink.
      .labelsHidden().tint(.stone)
    }
    .card()
  }
}
