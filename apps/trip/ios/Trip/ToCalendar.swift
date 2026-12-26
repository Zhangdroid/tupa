import QuickLook
import SwiftUI
import TripCore
import TupaAppUI
import TupaTokens
import TupaUI

/// Takes all plans into the calendar of this phone. iOS shows them first and asks which calendar.
struct ToCalendar: View {
  let plan: TripPlan
  @State private var opened: URL?
  @Environment(Toasts.self) private var toasts

  var body: some View {
    Button(action: open) {
      HStack(spacing: 10) {
        TupaIconView(.calendar).frame(width: 22, height: 22)
        Text(t("trip.toCalendar")).font(tupaFont(16, .semibold, relativeTo: .callout))
          .buttonWords()
      }
      .padding(.horizontal, 20).frame(minHeight: 48).contentShape(.capsule)
    }
    .buttonStyle(.plain)
    .frame(maxWidth: .infinity)
    .quickLookPreview($opened)
  }

  private func open() {
    let words = CalendarWords(
      number: t("form.number"), confirmation: t("form.confirmation"), seat: t("form.seat"),
      room: t("form.room"))
    let file = URL.temporaryDirectory.appending(path: "trip.ics")
    do {
      try Data(plan.calendar(words).utf8).write(to: file, options: .atomic)
      opened = file
    } catch {
      toasts.show(t("common.saveFailed"))
    }
  }
}
