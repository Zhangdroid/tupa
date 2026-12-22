import SwiftUI
import TripCore
import TupaTokens
import TupaUI

/// Everything about one plan, to read on the way: when, where, how to get there and the booking.
struct StopSheet: View {
  let plan: TripPlan
  let stop: Stop
  @Environment(Router.self) private var router
  @Environment(Toasts.self) private var toasts
  @Environment(\.dismiss) private var dismiss
  @Environment(\.openURL) private var openURL

  var body: some View {
    let details = stop.details
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: 22) {
          Text(stop.title).font(tupaFont(28, .bold, relativeTo: .title)).tracking(-0.4)
            .accessibilityAddTraits(.isHeader)
          SightView(stop: stop)
          fact(.clock, t("form.time")) {
            Text(
              formats.longDay(stop.day) + "   "
                + (stop.anytime
                  ? t("trip.anytime") : formats.clock(stop.start.clock(in: stop.timeZone))))
            if let end = stop.end { small(until(end)) }
          }
          if let status = details.status {
            fact(.check, t("form.status")) { Text(t("status.\(status.rawValue)")) }
          }
          if details.number != nil || details.seat != nil {
            fact(.ticket, t("form.number")) {
              if let number = details.number { Text(number) }
              if let seat = details.seat { small(t("form.seat") + " " + seat) }
            }
          }
          if let code = details.confirmation {
            fact(.receipt, t("form.confirmation")) {
              Button(code) {
                UIPasteboard.general.string = code
                toasts.show(t("stop.copied"))
              }
              .monospacedDigit()
              .accessibilityLabel(t("stop.copy", ["text": code]))
            }
          }
          if let place = stop.place {
            fact(.pin, t("form.place")) {
              Text(place)
              if let address = details.address { small(address) }
            }
          }
          if let people = details.people {
            fact(.talk, t("form.who")) {
              Text(plan.people.filter { people.contains($0.id) }.map(\.name).joined(separator: "   "))
            }
          }
          if let notes = stop.notes {
            fact(.notebook, t("form.notes")) { Text(notes).fontWeight(.regular) }
          }
          links
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 24).padding(.top, 8).padding(.bottom, 24)
      }
      .scrollBounceBehavior(.basedOnSize)
      .safeAreaInset(edge: .bottom) {
        HStack(spacing: 10) {
          Button(t("stop.addCost")) { router.form = .expense(plan, about: stop) }
            .font(tupaFont(16, .semibold, relativeTo: .callout))
            .frame(maxWidth: .infinity, minHeight: TupaTokens.Size.control + 4)
            .background(.field, in: .capsule)
          Button(t("common.edit")) { router.form = .stop(plan, day: stop.day, stop: stop) }
            .buttonStyle(PrimaryButton())
        }
        .padding(.horizontal, 24).padding(.top, 8).padding(.bottom, 8)
        // What scrolls below the buttons fades out before it reaches them.
        .background {
          Color.page.ignoresSafeArea()
            .overlay(alignment: .top) {
              LinearGradient(colors: [.page.opacity(0), .page], startPoint: .top, endPoint: .bottom)
                .frame(height: 20).offset(y: -20)
            }
        }
      }
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button { dismiss() } label: { IconLabel(t("common.cancel"), .close, size: 26) }
        }
      }
    }
    .font(tupaFont(17)).foregroundStyle(.ink).tint(.ink)
    .overlay(alignment: .bottom) { ToastView().padding(.bottom, 80) }
    .presentationDetents([.medium, .large])
    .presentationBackground(.page)
    .presentationCornerRadius(TupaTokens.Radius.sheet)
  }

  private func until(_ end: Date) -> String {
    let time = formats.clock(end.clock(in: stop.endTimeZone))
    if let day = stop.endDay, day != stop.day {
      return t("stop.untilDay", ["day": formats.longDay(day), "time": time])
    }
    return t("trip.until", ["time": time])
  }
  private func small(_ text: String) -> some View {
    Text(text).font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
  }
  private func fact(_ icon: TupaIcon, _ label: String, @ViewBuilder _ content: () -> some View)
    -> some View
  {
    HStack(alignment: .top, spacing: 14) {
      IconLabel(label, icon, size: 24).frame(width: 40, height: 40)
        .background(.ink.opacity(0.08), in: .circle)
      VStack(alignment: .leading, spacing: 2) { content() }
        .fontWeight(.semibold).frame(minHeight: 40, alignment: .leading)
    }
  }

  private var links: some View {
    let maps = MapLinks(stop, near: plan.destinations.first?.name)
    let rides = MapLinks.rides(to: stop.kind)
      ? [("Uber", maps.uber), ("Lyft", maps.lyft)].compactMap { name, address in
        // Only an app that is on this phone can call a car.
        address.flatMap { UIApplication.shared.canOpenURL($0) ? (name: name, address: $0) : nil }
      } : []
    return VStack(spacing: 0) {
      link(t("stop.google"), .directions, maps.google)
      link(t("stop.apple"), .directions, maps.apple)
      ForEach(rides, id: \.name) { ride in
        link(t("stop.ride", ["app": ride.name]), .car, ride.address)
      }
      if let booking = stop.details.link.flatMap(URL.init(string:)) {
        link(t("stop.openLink"), .ticket, booking)
      }
    }
  }
  private func link(_ title: String, _ icon: TupaIcon, _ address: URL) -> some View {
    Button { openURL(address) } label: {
      HStack(spacing: 14) {
        TupaIconView(icon).frame(width: 24).frame(width: 40)
        Text(title).fontWeight(.semibold)
      }
      .frame(minHeight: 52)
    }
    .buttonStyle(RowButton())
    .overlay(alignment: .top) { Rectangle().fill(.line).frame(height: 1) }
  }
}
