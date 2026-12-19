import SwiftUI

struct PhaseSummary: View {
  @Binding var trip: Trip
  @Binding var profile: Profile
  var now: Date
  var onSelect: (Stop) -> Void
  var onDay: (Date) -> Void
  var onMoney: () -> Void
  var onAdd: () -> Void

  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  private var calendar: Calendar { trip.calendar }
  private var phase: Phase {
    if trip.end < calendar.startOfDay(for: now) { return .after }
    if trip.isActive(now) { return .during }
    return .before
  }
  private enum Phase { case before, during, after }
  private var nextStop: Stop? { trip.next(at: now) }
  private var firstOpenDay: Date? {
    var date = calendar.startOfDay(for: trip.start)
    let end = calendar.startOfDay(for: trip.end)
    while date <= end {
      if !trip.items.contains(where: { calendar.isDate($0.date, inSameDayAs: date) }) {
        return date
      }
      guard let next = calendar.date(byAdding: .day, value: 1, to: date) else { break }
      date = next
    }
    return nil
  }
  private var selfID: UUID? {
    trip.travelers.first(where: { $0.name == profile.name })?.id ?? trip.travelers.first?.id
  }
  var body: some View {
    Group {
      switch phase {
      case .before: before
      case .during: upNext
      case .after: after
      }
    }
    .padding(20).frame(maxWidth: .infinity, alignment: .leading)
    .skySurface()
    .animation(
      reduceMotion ? nil : .smooth(duration: 0.3),
      value: phase == .before ? 0 : phase == .during ? 1 : 2)
  }

  private var before: some View {
    VStack(alignment: .leading, spacing: 14) {
      Text("UPCOMING TRIP").font(.custom("Tupa-Strong", size: 11)).tracking(1.4)
        .foregroundStyle(.white.opacity(0.65))
      Text(countdown).font(.custom("Tupa-Display", size: 30)).minimumScaleFactor(0.75)
      if let date = firstOpenDay {
        HStack {
          Text("\(emptyDayCount) open days").font(.subheadline)
            .foregroundStyle(.secondary)
          Spacer()
          AddPlanButton { onDay(date) }
        }
      } else {
        Label("Your trip is all planned", systemImage: "checkmark").font(
          .custom("Tupa-Text", size: 16)
        ).foregroundStyle(.secondary)
      }
    }
  }
  private var countdown: String {
    let days = max(
      0,
      calendar.dateComponents(
        [.day], from: calendar.startOfDay(for: now), to: calendar.startOfDay(for: trip.start)
      ).day ?? 0)
    return days == 0
      ? String(localized: "Your trip starts today")
      : days == 1
        ? String(localized: "Tomorrow")
        : String(localized: "\(days) days until \(trip.greetingPlace)")
  }
  private var emptyDayCount: Int {
    var count = 0
    var day = calendar.startOfDay(for: trip.start)
    while day <= calendar.startOfDay(for: trip.end) {
      if !trip.items.contains(where: { calendar.isDate($0.date, inSameDayAs: day) }) { count += 1 }
      guard let next = calendar.date(byAdding: .day, value: 1, to: day) else { break }
      day = next
    }
    return count
  }
  private var upNext: some View {
    VStack(alignment: .leading, spacing: 14) {
      Text(nextStop.map { $0.date <= now } == true ? "NOW" : "UP NEXT").font(
        .custom("Tupa-Strong", size: 11)
      ).tracking(1.4)
        .foregroundStyle(.white.opacity(0.65))
      if let stop = nextStop {
        HStack(spacing: 10) {
          Button {
            onSelect(stop)
          } label: {
            HStack(spacing: 12) {
              LandmarkArtwork(stop: stop, iconSize: 28)
              VStack(alignment: .leading, spacing: 4) {
                Text(stop.title).font(.custom("Tupa-Display", size: 19)).foregroundStyle(.primary)
                  .lineLimit(2)
                Text(
                  [
                    trip.daysTo(stop.date, from: now) == 1
                      ? String(localized: "Tomorrow")
                      : trip.daysTo(stop.date, from: now) > 1 ? trip.local(stop.date, day: true) : "",
                    trip.local(stop.date),
                    stop.location.isEmpty ? "" : Destination.cardAddress(stop.location),
                  ].filter { !$0.isEmpty }.joined(separator: " · ")
                ).font(.custom("Tupa-Text", size: 14)).foregroundStyle(.secondary).lineLimit(2)
              }
              Spacer(minLength: 0)
              ActionLine("chevron", 17).foregroundStyle(.secondary)
            }.contentShape(Rectangle())
          }.buttonStyle(.plain)
          if stop.hasPlace { DirectionsButton(stop: stop, profile: $profile) }
        }
      } else {
        Text("Nothing planned next").font(.custom("Tupa-Strong", size: 19)).foregroundStyle(.white)
        AddPlanButton(action: onAdd)
      }
    }
  }
  private var after: some View {
    let ledger = Ledger(trip, profile)
    let pending = !ledger.missing.isEmpty
    let remaining = ledger.balances.keys.sorted().filter { code in
      selfID.map { (ledger.balances[code]?[$0] ?? 0) != 0 } ?? false
    }
    return VStack(alignment: .leading, spacing: 10) {
      Text("Trip complete").font(.custom("Tupa-Display", size: 27))
      if pending {
        Text("Waiting for exchange rates")
      } else if remaining.isEmpty {
        Text("Your trip is all settled.")
      } else if let id = selfID {
        ForEach(remaining, id: \.self) { code in
          let balance = ledger.balances[code]?[id] ?? 0
          let value = abs(balance).formatted(.currency(code: code).presentation(.isoCode))
          Text(balance > 0 ? "You are owed \(value)" : "You owe \(value)").font(
            .custom("Tupa-Strong", size: 19))
        }
      }
      if pending || !remaining.isEmpty {
        Button("Review trip spending", action: onMoney).buttonStyle(.glass)
      }
    }
  }
}

struct TripLinks: View {
  let trip: Trip
  let profile: Profile
  var onIdeas: () -> Void
  var onMoney: () -> Void
  @Environment(\.dynamicTypeSize) private var typeSize

  private var spending: String {
    let ledger = Ledger(trip, profile)
    if ledger.codes.isEmpty { return String(localized: "No expenses yet") }
    return ledger.codes.map { code in
      (ledger.totals[code] ?? 0).formatted(.currency(code: code).presentation(.isoCode))
    }.joined(separator: " · ")
  }
  var body: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: 12) {
        ideasCard
        moneyCard
      }
      VStack(spacing: 12) {
        ideasCard
        moneyCard
      }
    }
  }
  private var ideasCard: some View {
    linkCard(
      title: String(localized: "Ideas"),
      detail: trip.ideas.isEmpty
        ? String(localized: "No ideas yet") : String(localized: "\(trip.ideas.count) ideas"),
      symbol: "ideas", action: onIdeas)
  }
  private var moneyCard: some View {
    linkCard(
      title: String(localized: "Money"),
      detail: spending,
      symbol: "money", action: onMoney)
  }
  private func linkCard(title: String, detail: String, symbol: String, action: @escaping () -> Void)
    -> some View
  {
    Button(action: action) {
      VStack(alignment: .leading, spacing: 15) {
        HStack {
          Glyph(symbol, 27)
          Spacer()
          ActionLine("chevron", 17).foregroundStyle(.secondary)
        }
        VStack(alignment: .leading, spacing: 3) {
          Text(title).font(.custom("Tupa-Strong", size: 18))
          Text(detail).font(.custom("Tupa-Text", size: 14)).foregroundStyle(.secondary).lineLimit(2)
        }
      }.frame(maxWidth: .infinity, minHeight: 94, alignment: .leading).padding(16).skySurface(24)
    }.buttonStyle(.plain).accessibilityLabel("Open \(title), \(detail)")
  }
}

struct AddPlanButton: View {
  let action: () -> Void
  var body: some View {
    Button(action: action) {
      HStack(spacing: 6) {
        ActionLine("plus", 16)
        Text("Add a plan").font(.custom("Tupa-Strong", size: 14))
      }.foregroundStyle(.white.opacity(0.91)).padding(.horizontal, 14).frame(minHeight: 34)
        .glassEffect(.clear.tint(.white.opacity(0.065)).interactive(), in: .capsule)
        .frame(minHeight: 44).contentShape(.capsule)
    }.buttonStyle(.plain)
  }
}
