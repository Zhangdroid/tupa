import SwiftUI

struct IdeasView: View {
  @Binding var trip: Trip
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @ViewState private var openID: UUID?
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
          if let confirmation {
            Label(confirmation, systemImage: "checkmark.circle.fill")
              .font(.subheadline).padding().frame(maxWidth: .infinity, alignment: .leading)
              .skySurface(16)
              .transition(.move(edge: .top).combined(with: .opacity))
          }
          ForEach(trip.ideas) { idea in
            VStack(spacing: 0) {
              HStack(spacing: 12) {
                Glyph(idea.kind, 26)
                VStack(alignment: .leading, spacing: 3) {
                  Text(idea.title).font(.headline).lineLimit(2)
                  if !idea.location.isEmpty {
                    Text(Destination.compact(idea.location)).font(.caption).foregroundStyle(
                      .secondary
                    ).lineLimit(1)
                  }
                }
                Spacer(minLength: 4)
                Button {
                  withAnimation(reduceMotion ? nil : .snappy(duration: 0.32)) {
                    openID = openID == idea.id ? nil : idea.id
                  }
                } label: {
                  Label(openID == idea.id ? "Close" : "Schedule", systemImage: "calendar")
                    .labelStyle(.titleAndIcon).font(.subheadline.weight(.medium))
                }.buttonStyle(.glass).foregroundStyle(
                  .white.opacity(openID == idea.id ? 0.72 : 0.96))
              }.padding(.vertical, 8)
              if openID == idea.id {
                schedulePanel(idea).transition(.opacity.combined(with: .move(edge: .top)))
              }
            }.padding(14).skySurface(24)
          }
        }
      }.padding().padding(.bottom, 88)
    }
    .animation(reduceMotion ? nil : .snappy(duration: 0.32), value: confirmation)
  }

  @ViewBuilder private func schedulePanel(_ idea: Stop) -> some View {
    let days = tripDays
    VStack(alignment: .leading, spacing: 12) {
      Text("Choose a day").font(.subheadline.weight(.medium))
      if days.isEmpty {
        Text("Add trip dates before scheduling an idea.").font(.footnote).foregroundStyle(
          .secondary)
      } else {
        ScrollView(.horizontal, showsIndicators: false) {
          HStack(spacing: 8) {
            ForEach(days, id: \.self) { day in
              Button {
                schedule(idea, on: day)
              } label: {
                Text(day.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day()))
                  .font(.subheadline).padding(.horizontal, 12).padding(.vertical, 9)
              }.buttonStyle(.glass).foregroundStyle(.white)
            }
          }
        }
      }
      Button("Cancel", role: .cancel) {
        withAnimation(reduceMotion ? nil : .snappy) { openID = nil }
      }.font(.subheadline)
    }
    .padding(14).frame(maxWidth: .infinity, alignment: .leading)
    .skySurface(16)
    .padding(.bottom, 10)
  }

  private var tripDays: [Date] {
    let calendar = trip.calendar
    guard trip.end >= trip.start else { return [] }
    var dates: [Date] = []
    var day = calendar.startOfDay(for: trip.start)
    let last = calendar.startOfDay(for: trip.end)
    while day <= last {
      dates.append(day)
      guard let next = calendar.date(byAdding: .day, value: 1, to: day) else { break }
      day = next
    }
    return dates
  }
  private func schedule(_ idea: Stop, on date: Date) {
    guard let index = trip.ideas.firstIndex(where: { $0.id == idea.id }) else { return }
    var planned = trip.ideas.remove(at: index)
    planned.date = date
    planned.status = "Planned"
    if !trip.items.contains(where: { $0.id == planned.id }) { trip.items.append(planned) }
    withAnimation(reduceMotion ? nil : .snappy(duration: 0.32)) {
      openID = nil
      confirmation = "\(idea.title) added to your plan"
    }
  }
  private func icon(_ kind: String) -> String {
    switch kind.lowercased() {
    case "food", "restaurant": return "fork.knife"
    case "stay", "hotel", "lodging": return "bed.double"
    case "transport", "transit": return "tram"
    case "sight", "sightseeing", "activity": return "sparkles"
    default: return "mappin.and.ellipse"
    }
  }
}
