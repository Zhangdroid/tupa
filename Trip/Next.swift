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
  private var balance: Decimal {
    guard let id = selfID else { return 0 }
    return trip.expenses.reduce(Decimal.zero) { total, expense in
      guard expense.currency == trip.currency, !expense.participants.isEmpty else { return total }
      var value = total
      if expense.payer == id { value += expense.amount }
      if expense.participants.contains(id) {
        value -=
          expense.shares?[id.uuidString] ?? expense.amount / Decimal(expense.participants.count)
      }
      return value
    }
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
        Button {
          onDay(date)
        } label: {
          Label(
            "\(emptyDayCount) open \(emptyDayCount == 1 ? "day" : "days") · Add a plan",
            systemImage: "calendar"
          )
          .font(.custom("Tupa-Strong", size: 16)).frame(maxWidth: .infinity, alignment: .leading)
          .contentShape(Rectangle())
        }.buttonStyle(.plain).padding(.top, 4)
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
      ? "Your trip starts today"
      : days == 1 ? "Tomorrow" : "\(days) days until \(trip.city.isEmpty ? trip.title : trip.city)"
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
              Glyph(stop.kind, 28)
              VStack(alignment: .leading, spacing: 4) {
                Text(stop.title).font(.custom("Tupa-Display", size: 19)).foregroundStyle(.primary)
                  .lineLimit(2)
                Text(
                  (trip.daysTo(stop.date, from: now) == 1
                    ? "Tomorrow · "
                    : trip.daysTo(stop.date, from: now) > 1
                      ? trip.local(stop.date, day: true) + " · " : "") + trip.local(stop.date)
                    + (stop.location.isEmpty ? "" : " · \(stop.location)")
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
        Button(action: onAdd) { Label("Add something", systemImage: "plus") }.buttonStyle(.glass)
      }
    }
  }
  private var after: some View {
    VStack(alignment: .leading, spacing: 12) {
      Text(balance == 0 ? "Trip complete" : balance > 0 ? "You are owed" : "You owe")
        .font(.custom("Tupa-Display", size: 27))
      Text(
        balance == 0
          ? "Your trip is all settled." : abs(balance).formatted(.currency(code: trip.currency))
      )
      .font(.custom("Tupa-Strong", size: 23)).contentTransition(.numericText())
      if balance != 0 {
        Button("Review trip spending", action: onMoney).buttonStyle(.glassProminent)
      }
    }
  }
}

struct TripLinks: View {
  let trip: Trip
  var onIdeas: () -> Void
  var onMoney: () -> Void
  @Environment(\.dynamicTypeSize) private var typeSize

  private var total: Decimal {
    trip.expenses.reduce(0) { $0 + ($1.currency == trip.currency ? $1.amount : 0) }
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
      title: "Ideas",
      detail: trip.ideas.isEmpty
        ? "No ideas yet" : "\(trip.ideas.count) \(trip.ideas.count == 1 ? "idea" : "ideas")",
      symbol: "ideas", action: onIdeas)
  }
  private var moneyCard: some View {
    linkCard(
      title: "Money",
      detail: total == 0 ? "No expenses yet" : total.formatted(.currency(code: trip.currency)),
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
