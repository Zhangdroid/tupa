import MapKit
import SwiftUI
import TripCore
import TupaAppUI
import TupaMap
import TupaTokens
import TupaUI

/// The choice beside the days that shows what has no day yet.
private let ideasOnly: Day = "ideas"

/// A plan or an idea and where it is, by its own position or the one that was found for its name.
private struct Placed: Identifiable, Hashable {
  let stop: Stop
  var isIdea = false
  let latitude: Double
  let longitude: Double
  var id: String { stop.id }
  var point: CLLocationCoordinate2D { .init(latitude: latitude, longitude: longitude) }
  /// Where it is among the choices above the map.
  var day: Day { isIdea ? ideasOnly : stop.day }
  /// An idea stays in the background until someone wants to see the ideas.
  func isShown(on day: Day?) -> Bool { day == nil ? !isIdea : self.day == day }
}

/// What a map of this trip can show.
@MainActor private struct Places {
  var placed: [Placed] = []
  /// Plans whose place nobody knows. Those that are still looked for are in neither list.
  var lost: [Stop] = []
  var lostIdeas: [Idea] = []
  var center: CLLocationCoordinate2D?

  init(_ plan: TripPlan, isDemo: Bool, ideas: Bool = false) {
    for stop in plan.days.flatMap(\.stops) {
      if let latitude = stop.details.latitude, let longitude = stop.details.longitude,
        CLLocationCoordinate2DIsValid(.init(latitude: latitude, longitude: longitude))
      {
        placed.append(Placed(stop: stop, latitude: latitude, longitude: longitude))
      } else if let one = Unplaced(stop) {
        switch Spots.shared.answer(one, near: plan.destinations) {
        case .at(let point):
          placed.append(Placed(stop: stop, latitude: point.latitude, longitude: point.longitude))
        case .nowhere: lost.append(stop)
        // Samples look nothing up.
        case nil: if isDemo { lost.append(stop) }
        }
      }
    }
    for idea in ideas ? plan.ideas : [] {
      func add(_ latitude: Double, _ longitude: Double) {
        placed.append(
          Placed(
            stop: Stop(idea, at: latitude, longitude), isIdea: true, latitude: latitude,
            longitude: longitude))
      }
      if let latitude = idea.latitude, let longitude = idea.longitude {
        if CLLocationCoordinate2DIsValid(.init(latitude: latitude, longitude: longitude)) {
          add(latitude, longitude)
        }
      } else if let one = Unplaced(idea) {
        switch Spots.shared.answer(one, near: plan.destinations) {
        case .at(let point): add(point.latitude, point.longitude)
        case .nowhere: lostIdeas.append(idea)
        case nil: if isDemo { lostIdeas.append(idea) }
        }
      }
    }
    center = plan.destinations.lazy.compactMap { Positions.shared.point(of: $0) }.first
      .map { .init(latitude: $0.latitude, longitude: $0.longitude) }
  }
}

/// Looks for the plans that have only a name, one after another.
private struct Looks: ViewModifier {
  let plan: TripPlan
  var ideas = false
  @Environment(Session.self) private var session
  func body(content: Content) -> some View {
    let missing =
      plan.days.flatMap(\.stops).compactMap { Unplaced($0) }
      + (ideas ? plan.ideas.compactMap { Unplaced($0) } : [])
    content.task(id: missing) {
      guard !session.isDemo else { return }
      while !Task.isCancelled {
        if let first = plan.destinations.first {
          await Positions.shared.find(first, in: plan.timeZone)
        }
        for one in missing where !Task.isCancelled {
          await Spots.shared.find(one, near: plan.destinations, in: plan.timeZone)
        }
        let done = missing.allSatisfy {
          Spots.shared.knows($0, near: plan.destinations)
        }
        if done { return }
        // Without a connection now, perhaps with one in a minute.
        try? await Task.sleep(for: .seconds(60))
      }
    }
  }
}

/// Where the trip goes: a still map with every place on it, and the way through each day. A tap
/// makes it a map to move around in. It is always there, also when no place is known yet.
struct TripMap: View {
  let plan: TripPlan
  /// The trip lies on a dark photo by day too, so it says what the phone shows.
  let scheme: ColorScheme
  @Environment(Session.self) private var session
  @Environment(Router.self) private var router
  @Namespace private var space
  /// Nobody could say where any of it is, so there is no map to draw.
  @State private var nowhere = false

  var body: some View {
    @Bindable var router = router
    let places = Places(plan, isDemo: session.isDemo)
    let known = !places.placed.isEmpty || places.center != nil
    // A trip that says nothing about where it goes has no map.
    if !plan.destinations.isEmpty || plan.days.contains(where: { !$0.stops.isEmpty }) {
      Button {
        router.showsMap = true
      } label: {
        face(places)
          .foregroundStyle(.ink)
          // Paper by day, also between dark cards. At night it would dazzle.
          .environment(\.colorScheme, scheme)
          .clipShape(.rect(cornerRadius: TupaTokens.Radius.card, style: .continuous))
      }
      .buttonStyle(PressButton())
      .matchedTransitionSource(id: "map", in: space) {
        $0.clipShape(.rect(cornerRadius: TupaTokens.Radius.card, style: .continuous))
      }
      .accessibilityLabel(t("trip.map"))
      .modifier(Looks(plan: plan))
      .task(id: known) {
        // A place may still be on its way. Samples look nothing up.
        if !known, !session.isDemo { try? await Task.sleep(for: .seconds(4)) }
        if !Task.isCancelled { nowhere = !known }
      }
      .fullScreenCover(isPresented: $router.showsMap) {
        WholeMap(plan: plan, scheme: scheme)
          .navigationTransition(.zoom(sourceID: "map", in: space))
      }
    }
  }

  @ViewBuilder private func face(_ places: Places) -> some View {
    if nowhere {
      HStack(spacing: 14) {
        TupaIconView(.pin).frame(width: 24, height: 24)
        VStack(alignment: .leading, spacing: 2) {
          Text(label(places)).font(tupaFont(16, .semibold))
          if !places.lost.isEmpty, !plan.readOnly {
            Text(t("trip.unplacedBody")).font(tupaFont(14, relativeTo: .footnote))
              .foregroundStyle(.muted)
          }
        }
        .multilineTextAlignment(.leading)
        .frame(maxWidth: .infinity, alignment: .leading)
      }
      .padding(18).background(.mapPaper)
    } else {
      Color.clear.aspectRatio(1 / 0.62, contentMode: .fit)
        .overlay { StillMap(places: places.placed, center: places.center) }
        .overlay(alignment: .topLeading) {
          HStack(spacing: 6) {
            TupaIconView(.pin).frame(width: 17, height: 17)
            Text(label(places))
          }
          .font(tupaFont(14, .semibold, relativeTo: .footnote))
          .padding(.leading, 11).padding(.trailing, 14).padding(.vertical, 8)
          .background(.mapPanel, in: .capsule).padding(14)
        }
        .overlay(alignment: .bottomTrailing) {
          Text(verbatim: "© OpenStreetMap").font(tupaFont(11, relativeTo: .caption2))
            .foregroundStyle(.muted)
            .padding(.horizontal, 7).padding(.vertical, 2)
            .background(.mapPaper.opacity(0.7), in: .capsule)
            .padding(.trailing, 14).padding(.bottom, 8)
        }
    }
  }

  private func label(_ places: Places) -> String {
    if !places.placed.isEmpty { return t("trip.places", ["count": places.placed.count]) }
    return places.lost.isEmpty ? t("trip.map") : t("trip.unplaced", ["count": places.lost.count])
  }
}

/// The plans that a map shows at first. A flight from another continent would make it a map of the
/// world.
private func close(_ places: [Placed]) -> [Placed] {
  guard !places.isEmpty else { return [] }
  let middle = places.sorted { $0.latitude < $1.latitude }[places.count / 2].point
  return places.filter { MKMapPoint($0.point).distance(to: MKMapPoint(middle)) < 400_000 }
}

/// The way through each day. Lines from one day to the next would only cross them.
private func ways(_ places: [Placed]) -> [[Placed]] {
  Dictionary(grouping: close(places.filter { !$0.isIdea }), by: \.day).sorted { $0.key < $1.key }.map(\.value)
    .filter { $0.count > 1 }
}

/// The part of the world for a small picture. The signs stay below its label.
private func part(of places: [Placed], center: CLLocationCoordinate2D?, in size: CGSize)
  -> MKMapRect?
{
  let points = close(places).map { MKMapPoint($0.point) }
  let all = points.isEmpty ? center.map { [MKMapPoint($0)] } ?? [] : points
  guard let first = all.first else { return nil }
  let (west, east) = (all.map(\.x).min() ?? 0, all.map(\.x).max() ?? 0)
  let (north, south) = (all.map(\.y).min() ?? 0, all.map(\.y).max() ?? 0)
  let room = CGRect(x: 40, y: 88, width: size.width - 80, height: size.height - 88 - 34)
  // A single place shows its part of the town, and a town without places all of itself.
  let least =
    MKMapPointsPerMeterAtLatitude(first.coordinate.latitude) * (points.isEmpty ? 12_000 : 1500)
  let scale = max(max(east - west, least) / room.width, (south - north) / room.height)
  return MKMapRect(
    x: (west + east) / 2 - room.midX * scale, y: (north + south) / 2 - room.midY * scale,
    width: size.width * scale, height: size.height * scale)
}

/// Plans that lie too close together for a sign each.
private struct Spot: Identifiable {
  var places: [Placed]
  var at: CGPoint
  var quiet = false
  var id: String { places[0].id }

  /// The chosen plan comes first, then those of the day. The first of a spot gives it its place.
  static func gather(
    _ points: [(place: Placed, at: CGPoint)], chosen: String? = nil, day: Day? = nil
  ) -> [Spot] {
    let sorted = (0...2).flatMap { level in
      points.filter { rank($0.place, chosen, day) == level }
    }
    return sorted.reduce(into: []) { spots, next in
      let quiet = rank(next.place, chosen, day) == 2
      let near = spots.firstIndex { hypot($0.at.x - next.at.x, $0.at.y - next.at.y) < 38 }
      guard let near else {
        return spots.append(Spot(places: [next.place], at: next.at, quiet: quiet))
      }
      // Something quiet hides behind what matters, and is not counted there.
      if spots[near].quiet || !quiet { spots[near].places.append(next.place) }
    }
  }
  private static func rank(_ place: Placed, _ chosen: String?, _ day: Day?) -> Int {
    place.id == chosen ? 0 : place.isShown(on: day) ? 1 : 2
  }
}

/// One picture instead of a live map, so the page scrolls as smoothly as without it.
private struct StillMap: View {
  let places: [Placed]
  let center: CLLocationCoordinate2D?
  private struct Look: Equatable {
    var places: [Placed]
    var latitude: Double?
    var longitude: Double?
    var size: CGSize
    var dark: Bool
  }
  /// A trip that opens again has its map at once.
  private static var drawn: [(look: Look, image: UIImage)] = []
  @State private var picture: UIImage?
  @State private var walked = false
  @State private var size = CGSize.zero
  @Environment(\.displayScale) private var scale
  @Environment(\.colorScheme) private var scheme
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    let look = Look(
      places: places, latitude: center?.latitude, longitude: center?.longitude, size: size,
      dark: scheme == .dark)
    let rect = size.width > 60 ? part(of: places, center: center, in: size) : nil
    ZStack {
      // As light as the map, so that the map only gains its lines.
      Rectangle().fill(.mapPaper)
      if let picture { Image(uiImage: picture).resizable().transition(.opacity) }
      if let rect {
        // The signs need no connection.
        ForEach(ways(places), id: \.first?.id) { way in
          Way(points: way.map { at($0, in: rect) }).trim(to: walked || reduceMotion ? 1 : 0)
            .stroke(
              .mapSign, style: StrokeStyle(lineWidth: 3, lineCap: .round, dash: [0.01, 6.6]))
        }
        let frame = CGRect(origin: .zero, size: size)
        let spots = Spot.gather(
          places.map { ($0, at($0, in: rect)) }.filter { frame.contains($0.1) })
        ForEach(spots) { spot in
          MapSign(spot: spot).position(x: spot.at.x, y: spot.at.y - MapSign.rise)
        }
      }
    }
    .onGeometryChange(for: CGSize.self) {
      $0.size
    } action: {
      size = $0
    }
    .onScrollVisibilityChange(threshold: 0.5) { seen in
      if seen { withAnimation(.easeInOut(duration: 1.4)) { walked = true } }
    }
    .animation(.easeOut(duration: 0.3), value: picture)
    .task(id: look) {
      guard let rect else { return }
      if let known = Self.drawn.first(where: { $0.look == look }) {
        picture = known.image
        return
      }
      let shot = await mapPicture(
        southWest: MKMapPoint(x: rect.minX, y: rect.maxY).coordinate,
        northEast: MKMapPoint(x: rect.maxX, y: rect.minY).coordinate, size: size, scale: scale,
        dark: scheme == .dark, language: t.language, places: [])
      guard let shot, !Task.isCancelled else { return }
      Self.drawn = [(look, shot.image)] + Self.drawn.prefix(7)
      picture = shot.image
    }
  }

  private func at(_ place: Placed, in rect: MKMapRect) -> CGPoint {
    let point = MKMapPoint(place.point)
    return CGPoint(
      x: (point.x - rect.minX) / rect.width * size.width,
      y: (point.y - rect.minY) / rect.height * size.height)
  }
}

private nonisolated struct Way: Shape {
  let points: [CGPoint]
  func path(in rect: CGRect) -> Path {
    Path { path in
      if points.count > 1 { path.addLines(points) }
    }
  }
}

/// What kind of plan is there, or how many. It stands above its point, so that the name of the town
/// stays readable.
private struct MapSign: View {
  let spot: Spot
  var chosen = false
  /// How far its middle lies above its point.
  static let rise: CGFloat = 19
  var body: some View {
    let fill: Color = chosen ? .lit : spot.quiet ? .mapQuiet : .mapSign
    VStack(spacing: 3) {
      Group {
        if spot.places.count == 1 || chosen {
          let first = spot.places[0]
          // Among the plans of a day an idea has to look like something else.
          TupaIconView(first.isIdea && spot.quiet ? .idea : first.stop.kind.icon).frame(width: 19, height: 19)
        } else {
          Text(String(spot.places.count)).font(tupaFont(15, .bold, relativeTo: .footnote))
            .monospacedDigit()
        }
      }
      .foregroundStyle(
        chosen ? Color(TupaTokens.ColorValue.onLit) : spot.quiet ? .mapSign : .onMapSign)
      .frame(width: 34, height: 34)
      .background(fill, in: .circle)
      .overlay { Circle().strokeBorder(.mapPanel, lineWidth: 2) }
      .shadow(color: .shade.opacity(0.3), radius: 4, y: 2)
      .scaleEffect(chosen ? 1.28 : spot.quiet ? 0.72 : 1, anchor: .bottom)
      Circle().fill(spot.quiet ? .mapQuiet : .mapSign).frame(width: 7, height: 7)
        .background { Circle().fill(.mapPanel).padding(-2) }
    }
    .animation(TupaTokens.Motion.lift, value: chosen)
    .dynamicTypeSize(...DynamicTypeSize.large)
  }
}

/// The whole map. A day shows its own way, and its plans pass by below.
private struct WholeMap: View {
  let plan: TripPlan
  let scheme: ColorScheme
  @State private var chosen: String?
  @State private var day: Day?
  @State private var spots: [Spot] = []
  @State private var view = MapView([], number: 0)
  @State private var points: MapPlaces?
  /// The next plan, chosen before anyone pressed anything.
  @State private var next: String?
  /// The card in the middle of the row.
  @State private var row: String?
  @Environment(Session.self) private var session
  @Environment(Router.self) private var router
  @Environment(\.dismiss) private var dismiss
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    let places = Places(plan, isDemo: session.isDemo, ideas: true)
    // An idea that was pressed has its card beside those of the day.
    let shown = places.placed.filter { $0.isShown(on: day) || $0.isIdea && $0.id == chosen }
    let lost = places.lost.filter { day == nil || $0.day == day }
    ZStack(alignment: .topLeading) {
      Rectangle().fill(.mapPaper)
      MapCanvas(
        dark: scheme == .dark, language: t.language, ways: ways(shown).map { $0.map(\.point) },
        view: view, room: UIEdgeInsets(top: 190, left: 56, bottom: 220, right: 56)
      ) { map in
        points = map
        arrange(places.placed)
      } isSign: {
        sign(at: $0) != nil
      } onTap: {
        if let spot = sign(at: $0) { press(spot) } else { chosen = nil }
      }
      // The clock and the battery stay readable over the names of streets.
      LinearGradient(
        stops: [
          .init(color: .mapPaper.opacity(0.9), location: 0),
          .init(color: .mapPaper.opacity(0.8), location: 0.55),
          .init(color: .mapPaper.opacity(0), location: 1),
        ], startPoint: .top, endPoint: .bottom
      )
      .frame(height: 100).allowsHitTesting(false)
      // The signs lie over it, but every touch goes to the map, so a drag can begin on one.
      ForEach(spots) { spot in
        Button {
          press(spot)
        } label: {
          MapSign(spot: spot, chosen: chosen == spot.id).padding(.horizontal, 5)
            .contentShape(.rect)
        }
        .buttonStyle(.plain).allowsHitTesting(false)
        .accessibilityLabel(
          spot.places.count == 1
            ? spot.places[0].stop.title : t("trip.places", ["count": spot.places.count])
        )
        .position(x: spot.at.x, y: spot.at.y - MapSign.rise)
        .zIndex(chosen == spot.id ? 2 : spot.quiet ? 0 : 1)
      }
    }
    .ignoresSafeArea()
    .overlay(alignment: .top) { top(places.placed) }
    .overlay(alignment: .bottom) {
      bottom(shown, lost, day == ideasOnly ? places.lostIdeas : [])
    }
    .modifier(Looks(plan: plan, ideas: true))
    .modifier(Forms(overMap: true))
    .onAppear {
      if case .now = plan.phase, let today = plan.openingDay(),
        places.placed.contains(where: { $0.day == today })
      {
        day = today
        // Someone who opens it on the way wants the next place, not the first one of the morning.
        if let stop = plan.next, stop.day == today, places.placed.contains(where: { $0.id == stop.id })
        {
          (next, chosen, row) = (stop.id, stop.id, stop.id)
        }
      }
      look(at: places.placed.filter { $0.isShown(on: day) }, or: places.center)
    }
    .onChange(of: places.placed) {
      arrange(places.placed)
      // A place that was just found should be seen, unless someone looks at something.
      if chosen == nil || chosen == next { look(at: shown, or: places.center) }
    }
    .onChange(of: chosen) { arrange(places.placed) }
    .onChange(of: day) {
      arrange(places.placed)
      guard chosen == nil else { return }
      // The row keeps its place otherwise, so another day would begin with a later card.
      row = shown.first?.id ?? "lost"
      look(at: shown.isEmpty ? places.placed : shown, or: places.center)
    }
    .foregroundStyle(.ink).tint(.ink)
    .environment(\.colorScheme, scheme).environment(\.standsOnPhoto, false)
    .environment(\.destinations, plan.destinations)
    .font(tupaFont(17))
  }

  private func look(at places: [Placed], or center: CLLocationCoordinate2D?) {
    var all = close(places).map(\.point)
    if all.isEmpty, let center {
      all = [-0.05, 0.05].map {
        .init(latitude: center.latitude + $0, longitude: center.longitude + $0)
      }
    }
    // Nobody knows where it is, so it could be anywhere.
    if all.isEmpty {
      all = [.init(latitude: -45, longitude: -110), .init(latitude: 65, longitude: 150)]
    }
    view = MapView(all, number: view.number + 1)
  }

  private func arrange(_ placed: [Placed]) {
    guard let points else { return }
    spots = Spot.gather(placed.map { ($0, points.point($0.point)) }, chosen: chosen, day: day)
  }

  /// The nearest sign that a finger there can mean.
  private func sign(at point: CGPoint) -> Spot? {
    func away(_ spot: Spot) -> CGFloat {
      hypot(spot.at.x - point.x, spot.at.y - MapSign.rise - point.y)
    }
    return spots.filter { away($0) < 26 }.min { away($0) < away($1) }
  }
  private func press(_ spot: Spot) {
    let first = MKMapPoint(spot.places[0].point)
    let apart = spot.places.contains { MKMapPoint($0.point).distance(to: first) > 40 }
    if chosen == spot.id {
      // Several share one address, so each press takes the next.
      if spot.places.count > 1 { choose(spot.places[1]) }
    } else if apart {
      // They come apart first.
      view = MapView(spot.places.map(\.point), number: view.number + 1)
    } else {
      choose(spot.places[0])
    }
  }
  private func choose(_ place: Placed) {
    if day != nil, !place.isIdea, place.day != day { day = place.day }
    chosen = place.id
    withAnimation(reduceMotion ? nil : .smooth(duration: 0.4)) { row = place.id }
  }

  private func choices(_ placed: [Placed]) -> some View {
    HStack(spacing: 0) {
      choice(nil, empty: false) { Text(t("trip.allDays")).padding(.horizontal, 8) }
      if !plan.ideas.isEmpty {
        choice(ideasOnly, empty: false) { Text(t("trip.ideas")).padding(.horizontal, 8) }
      }
      ForEach(plan.days) { item in
        choice(item.day, empty: !placed.contains { $0.day == item.day }) {
          VStack(spacing: 0) {
            Text(formats.weekday(item.day)).font(tupaFont(12, relativeTo: .caption2))
            Text(String(Int(item.day.suffix(2)) ?? 0)).font(tupaFont(17, .bold))
              .monospacedDigit()
          }
        }
        .accessibilityLabel(formats.longDay(item.day))
      }
    }
    .padding(5)
  }

  private func top(_ placed: [Placed]) -> some View {
    HStack(spacing: 10) {
      Button {
        dismiss()
      } label: {
        IconLabel(t("common.close"), .close, size: 24).frame(width: 48, height: 48)
          .background(.mapPanel, in: .circle)
      }
      .buttonStyle(PressButton())
      if plan.days.count > 1 {
        ScrollViewReader { reader in
          // Five days fit beside the button on most phones, but not with the ideas or on a small one.
          ViewThatFits(in: .horizontal) {
            choices(placed)
            ScrollView(.horizontal) { choices(placed) }
              .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize, axes: .horizontal)
          }
          .fixedSize(horizontal: false, vertical: true)
          .background(.mapPanel, in: .capsule).clipShape(.capsule)
          .onChange(of: day, initial: true) {
            withAnimation(TupaTokens.Motion.morph) { reader.scrollTo(day ?? "", anchor: .center) }
          }
        }
      }
      Spacer(minLength: 0)
    }
    .shadow(color: .shade.opacity(0.18), radius: 10, y: 4)
    .padding(.horizontal, 16).padding(.top, 6)
    .dynamicTypeSize(...DynamicTypeSize.xLarge)
    .sensoryFeedback(.selection, trigger: day)
  }

  private func choice(_ value: Day?, empty: Bool, @ViewBuilder label: () -> some View) -> some View
  {
    let on = value == day
    return Button {
      chosen = nil
      day = value
    } label: {
      label().font(tupaFont(15, .semibold))
        .foregroundStyle(on ? .onInk : empty ? .muted : .ink)
        .frame(minWidth: 44, minHeight: 48)
        .background(on ? .ink : .clear, in: .capsule).contentShape(.capsule)
    }
    .buttonStyle(.plain).id(value ?? "")
    .accessibilityAddTraits(on ? .isSelected : [])
  }

  private func bottom(_ shown: [Placed], _ lost: [Stop], _ ideas: [Idea]) -> some View
  {
    VStack(spacing: 8) {
      ScrollView(.horizontal) {
        HStack(alignment: .bottom, spacing: 10) {
          ForEach(shown) { card($0) }
          if !lost.isEmpty {
            missing(t("trip.unplaced", ["count": lost.count]), lost, \.title) { stop in
              router.form =
                plan.readOnly ? .view(plan, stop) : .stop(plan, day: stop.day, stop: stop)
            }
          }
          if !ideas.isEmpty {
            missing(t("trip.unplacedIdeas", ["count": ideas.count]), ideas, \.name) { idea in
              if !plan.readOnly { router.form = .stop(plan, idea: idea) }
            }
          }
        }
        .scrollTargetLayout()
        .padding(.vertical, 12)
      }
      .contentMargins(.horizontal, 16, for: .scrollContent)
      .scrollTargetBehavior(.viewAligned).scrollPosition(id: $row, anchor: .center)
      .scrollIndicators(.hidden).scrollClipDisabled()
      .frame(maxHeight: 210).fixedSize(horizontal: false, vertical: true)
      Text(
        .init(
          "[OpenFreeMap](https://openfreemap.org) [© OpenMapTiles](https://www.openmaptiles.org) [© OpenStreetMap](https://www.openstreetmap.org/copyright)"
        )
      )
      .font(tupaFont(11, relativeTo: .caption2)).foregroundStyle(.muted).tint(.muted)
      .padding(.horizontal, 8).padding(.vertical, 2)
      .background(.mapPaper.opacity(0.7), in: .capsule)
    }
  }

  /// The first press shows where it is, the next one opens it.
  private func card(_ place: Placed) -> some View {
    let stop = place.stop
    let hint = stop.notes?.split(separator: "\n").first.map(String.init) ?? t("trip.ideas")
    let time = stop.anytime ? t("trip.anytime") : formats.clock(stop.start.clock(in: stop.timeZone))
    return HStack(spacing: 6) {
      Button {
        if chosen == place.id {
          if !place.isIdea {
            router.form = .view(plan, stop)
          } else if !plan.readOnly, let idea = plan.ideas.first(where: { $0.id == place.id }) {
            router.form = .stop(plan, idea: idea)
          }
          return
        }
        choose(place)
        view = MapView([place.point], number: view.number + 1)
      } label: {
        HStack(spacing: 12) {
          StopMark(stop: stop)
          VStack(alignment: .leading, spacing: 1) {
            Text(stop.title).font(tupaFont(16, .semibold)).multilineTextAlignment(.leading)
            Text(
              place.isIdea ? hint : day == nil ? formats.day(stop.day) + " · " + time : time
            )
            .lineLimit(place.isIdea ? 1 : nil)
              .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
          }
          .frame(maxWidth: .infinity, alignment: .leading)
        }
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      Directions(stop: stop, near: plan.destinations.first?.name)
    }
    .padding(14)
    .frame(width: 304).frame(minHeight: 84)
    .background(.mapPanel, in: .rect(cornerRadius: 28, style: .continuous))
    .overlay {
      RoundedRectangle(cornerRadius: 28, style: .continuous)
        .strokeBorder(.lit, lineWidth: 2.5).opacity(chosen == place.id ? 1 : 0)
    }
    .shadow(color: .shade.opacity(0.18), radius: 10, y: 4)
    .animation(.easeOut(duration: 0.2), value: chosen)
  }

  private func missing<One: Identifiable>(
    _ title: String, _ lost: [One], _ name: KeyPath<One, String>, open: @escaping (One) -> Void
  ) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(title).font(tupaFont(16, .semibold))
      if !plan.readOnly {
        Text(t("trip.unplacedBody")).font(tupaFont(14, relativeTo: .footnote))
          .foregroundStyle(.muted)
      }
      ScrollView(.horizontal) {
        HStack(spacing: 8) {
          ForEach(lost) { one in
            Button {
              open(one)
            } label: {
              Text(one[keyPath: name]).font(tupaFont(15, .semibold)).padding(.horizontal, 15)
                .frame(minHeight: 44).background(.field, in: .capsule)
            }
            .buttonStyle(PressButton())
          }
        }
      }
      .scrollIndicators(.hidden).padding(.top, 6)
    }
    .padding(16).frame(width: 304, alignment: .leading)
    .background(.mapPanel, in: .rect(cornerRadius: 28, style: .continuous))
    .shadow(color: .shade.opacity(0.18), radius: 10, y: 4)
    .id("lost")
  }
}
