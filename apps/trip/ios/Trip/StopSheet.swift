import SwiftUI
import TripCore
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI

/// Everything about one plan, to read on the way: when, where, how to get there and the booking.
struct StopSheet: View {
  let plan: TripPlan
  let stop: Stop
  @Environment(Router.self) private var router
  @Environment(RecordStore.self) private var store
  @Environment(Toasts.self) private var toasts
  @Environment(\.dismiss) private var dismiss
  @Environment(\.openURL) private var openURL

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: 22) {
          Text(stop.title).font(tupaFont(28, .bold, relativeTo: .title)).tracking(-0.4)
            .accessibilityAddTraits(.isHeader)
          facts
          Papers(plan: plan, of: stop.id)
          OnFoot(plan: plan, stop: stop) { links }
          SightView(stop: stop)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 24).padding(.top, 8).padding(.bottom, 24)
      }
      .scrollBounceBehavior(.basedOnSize)
      .scrollEdgeEffectStyle(.soft, for: .top)
      .scrolls(
        above: HStack(spacing: 10) {
          if !plan.readOnly {
            if let expense = plan.expense(of: stop) {
              quiet(t("stop.seeExpense")) { router.form = .expense(plan, expense) }
            } else {
              quiet(t(stop.details.price == nil ? "stop.addCost" : "stop.addPrice")) {
                router.form = .expense(plan, about: stop)
              }
            }
            quiet(t("common.edit")) { router.form = .stop(plan, day: stop.day, stop: stop) }
          }
        }
        .padding(.horizontal, 24).padding(.top, 4).padding(.bottom, 8)
      )
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button {
            dismiss()
          } label: {
            IconLabel(t("common.close"), .close, size: 26)
          }
        }
        ToolbarItem(placement: .topBarTrailing) {
          if !plan.readOnly {
            Menu {
              StopMoves(plan: plan, stop: stop) { change in
                dismiss()
                change.apply(to: stop, in: plan, store, toasts)
              }
            } label: {
              IconLabel(t("stop.more"), .settings, size: 24)
            }
          }
        }
      }
    }
    .font(tupaFont(17)).foregroundStyle(.ink).tint(.ink)
    .overlay(alignment: .bottom) { ToastView().padding(.bottom, 80) }
    .presentationDetents([.fraction(plan.readOnly ? 0.62 : 0.72), .large])
    .glassSheet()
  }

  /// When and where come first. That is what people look up on the way.
  private var facts: some View {
    let details = stop.details
    return VStack(alignment: .leading, spacing: 18) {
      fact(.clock, t("form.time")) {
        let end = stop.end.map { formats.clock($0.clock(in: stop.endTimeZone)) }
        let later = stop.endDay.map { $0 != stop.day } ?? false
        Text(
          stop.anytime
            ? t("trip.anytime")
            : [formats.clock(stop.start.clock(in: stop.timeZone)), later ? nil : end]
              .compactMap(\.self).joined(separator: " – "))
        small(formats.longDay(stop.day))
        if later, let end, let day = stop.endDay {
          small(t("stop.untilDay", ["day": formats.longDay(day), "time": end]))
        }
      }
      if let status = details.status {
        fact(.check, t("form.status")) { Text(t("status.\(status.rawValue)")) }
      }
      if details.number != nil || details.seat != nil || details.carrier != nil {
        fact(.ticket, t("form.number")) {
          let names = [details.carrier, details.number].compactMap(\.self)
          if !names.isEmpty { Text(names.joined(separator: " ")) }
          if let seat = details.seat { small(t("form.seat") + " " + seat) }
        }
      }
      if let room = details.room { fact(.key, t("form.room")) { Text(room) } }
      if let price = details.price {
        fact(.coin, t("form.price")) {
          Text(formats.money(price.minor, price.currency)).monospacedDigit()
          if let provider = details.provider { small(provider) }
        }
      } else if details.confirmation == nil, let provider = details.provider {
        fact(.receipt, t("form.provider")) { Text(provider) }
      }
      if let code = details.confirmation {
        fact(.receipt, t("form.confirmation")) {
          small(
            [t("form.confirmation"), details.price == nil ? details.provider : nil]
              .compactMap(\.self).joined(separator: " · "))
          Button {
            UIPasteboard.general.string = code
            toasts.show(t("stop.copied"))
          } label: {
            HStack(spacing: 10) {
              Text(code).monospacedDigit()
              Text(t("stop.copyShort")).font(tupaFont(14, .semibold, relativeTo: .footnote))
                .foregroundStyle(.muted).buttonWords().layoutPriority(1)
            }
            .frame(minHeight: 28).contentShape(.rect)
          }
          .buttonStyle(.plain)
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
          Text(
            plan.people.filter { people.contains($0.id) }.map(\.name).joined(separator: "   ")
          )
        }
      }
      if let notes = stop.notes {
        fact(.notebook, t("form.notes")) {
          Text(withLinks(notes)).fontWeight(.regular).tint(.ink)
        }
      }
    }
    .padding(16)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(.field, in: .rect(cornerRadius: 24, style: .continuous))
  }

  /// People open this to read, so neither button stands out.
  private func quiet(_ title: String, _ action: @escaping () -> Void) -> some View {
    Button(title, action: action)
      .font(tupaFont(16, .semibold, relativeTo: .callout))
      .frame(maxWidth: .infinity, minHeight: TupaTokens.Size.control + 4)
      .onGlass(.regular.interactive(), in: .capsule).contentShape(.capsule)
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
      VStack(alignment: .leading, spacing: 4) { content() }
        .fontWeight(.semibold).frame(minHeight: 40, alignment: .leading)
    }
  }

  private var links: some View {
    let maps = MapLinks(stop, near: plan.destinations.first?.name)
    let rides =
      MapLinks.rides(to: stop.kind)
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
    Button {
      openURL(address)
    } label: {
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
