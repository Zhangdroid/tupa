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
            VStack(spacing: 0) {
              HStack(spacing: 12) {
                Glyph(idea.kind, 26)
                VStack(alignment: .leading, spacing: 3) {
                  Text(idea.title).font(.headline).lineLimit(2)
                  if !idea.location.isEmpty {
                    Text(Destination.cardAddress(idea.location)).font(.caption).foregroundStyle(
                      .secondary
                    ).lineLimit(1)
                  }
                }
                Spacer(minLength: 4)
                Button {
                  if openID != idea.id { chosen = proposed(idea) }
                  withAnimation(motion) { openID = openID == idea.id ? nil : idea.id }
                } label: {
                  HStack(spacing: 5) {
                    ActionLine(openID == idea.id ? "up" : "calendar", 17)
                    if openID != idea.id { Text("Schedule").font(.custom("Tupa-Strong", size: 14)) }
                  }.frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                }.buttonStyle(.plain).foregroundStyle(.white.opacity(0.88))
                  .accessibilityLabel(openID == idea.id ? "Close" : "Schedule")
              }.padding(.vertical, 8)
              if openID == idea.id {
                schedulePanel(idea).transition(.opacity)
              }
            }.padding(.horizontal, 16).padding(.vertical, 6).skySurface(24).clipShape(
              .rect(cornerRadius: 24))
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
