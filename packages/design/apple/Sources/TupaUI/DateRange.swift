#if os(iOS)
  import SwiftUI
  import TupaTokens

  /// A first and a last day in one calendar. Days are read and written in UTC. The first tap starts,
  /// the second ends, and a tap before the start begins again.
  public struct DateRangeCalendar: View {
    @Binding var start: Date?
    @Binding var end: Date?
    let locale: Locale
    /// The first day of the month that shows.
    @State private var month: Date
    @State private var step = 1
    /// The next tap chooses the last day.
    @Binding var ending: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    public init(
      start: Binding<Date?>, end: Binding<Date?>, ending: Binding<Bool>, locale: Locale
    ) {
      _ending = ending
      (_start, _end, self.locale) = (start, end, locale)
      let day = start.wrappedValue ?? Self.today
      _month = State(initialValue: Self.calendar(locale).dateInterval(of: .month, for: day)!.start)
    }

    /// In the order that a calendar counts them.
    private static let weekdays: [Locale.Weekday] = [
      .sunday, .monday, .tuesday, .wednesday, .thursday, .friday, .saturday,
    ]
    private static func calendar(_ locale: Locale) -> Calendar {
      var calendar = Calendar(identifier: .gregorian)
      calendar.locale = locale
      // The calendar itself does not follow a chosen first day.
      calendar.firstWeekday = 1 + weekdays.firstIndex(of: locale.firstDayOfWeek)!
      calendar.timeZone = .gmt
      return calendar
    }
    private static var today: Date {
      let parts = Calendar.current.dateComponents([.year, .month, .day], from: .now)
      return calendar(.current).date(from: parts)!
    }
    private var calendar: Calendar { Self.calendar(locale) }

    private var days: [Date?] {
      let count = calendar.range(of: .day, in: .month, for: month)!.count
      let blank = (calendar.component(.weekday, from: month) - calendar.firstWeekday + 7) % 7
      return Array(repeating: nil, count: blank)
        + (0..<count).map { calendar.date(byAdding: .day, value: $0, to: month) }
    }
    private func text(_ date: Date, _ style: Date.FormatStyle) -> String {
      var style = style.locale(locale)
      style.timeZone = .gmt
      return date.formatted(style)
    }

    public var body: some View {
      VStack(spacing: 6) {
        HStack {
          Text(text(month, .dateTime.month(.wide).year()))
            .font(tupaFont(17, .semibold)).contentTransition(.numericText())
          Spacer()
          arrow(.left, -1)
          arrow(.right, 1)
        }
        let names = calendar.veryShortStandaloneWeekdaySymbols
        LazyVGrid(columns: columns, spacing: 0) {
          ForEach(0..<7, id: \.self) { index in
            Text(names[(index + calendar.firstWeekday - 1) % 7])
              .font(tupaFont(13, .medium, relativeTo: .caption)).foregroundStyle(.muted)
              .frame(height: 26)
          }
        }
        .accessibilityHidden(true)
        LazyVGrid(columns: columns, spacing: 2) {
          ForEach(Array(days.enumerated()), id: \.offset) { _, day in
            if let day { cell(day) } else { Color.clear.frame(height: 42) }
          }
        }
        // What lies below glides along when a month has a week more.
        .frame(height: CGFloat((days.count + 6) / 7) * 44 - 2, alignment: .top)
        .id(month)
        .transition(
          reduceMotion
            ? .opacity
            : .asymmetric(
              insertion: .opacity.combined(with: .offset(x: CGFloat(step) * 28)),
              removal: .opacity.animation(.easeOut(duration: 0.14))))
      }
      .dynamicTypeSize(...DynamicTypeSize.accessibility1)
      .sensoryFeedback(.selection, trigger: [start, end])
    }

    private var columns: [GridItem] { Array(repeating: GridItem(spacing: 0), count: 7) }

    /// "Last month" and "next month" in the language of the page.
    private func stepName(_ by: Int) -> String {
      var style = Date.RelativeFormatStyle(presentation: .named)
      (style.locale, style.calendar) = (locale, calendar)
      return calendar.date(byAdding: .month, value: by, to: .now)!.formatted(style)
    }

    private func arrow(_ icon: TupaIcon, _ by: Int) -> some View {
      Button {
        step = by
        withAnimation(.easeOut(duration: 0.3)) {
          month = calendar.date(byAdding: .month, value: by, to: month)!
        }
      } label: {
        IconLabel(stepName(by), icon, size: 24).frame(width: 44, height: 44).contentShape(.rect)
      }
      .buttonStyle(.borderless).tint(.ink)
    }

    private func cell(_ day: Date) -> some View {
      let last = end ?? start
      let isEnd = day == start || day == last
      let within = start.map { day >= $0 && day <= last! } ?? false
      return Button { choose(day) } label: {
        Text(String(calendar.component(.day, from: day)))
          .font(tupaFont(17, isEnd ? .bold : .medium)).monospacedDigit()
          // Days that are over can still be chosen, for a trip that is written down later.
          .foregroundStyle(isEnd ? .onInk : day < Self.today && !within ? .muted : .ink)
          .opacity(day < Self.today && !within ? 0.62 : 1)
          .frame(maxWidth: .infinity, minHeight: 42)
          .background {
            if isEnd { Circle().fill(.ink).frame(width: 40, height: 40) }
          }
          .background {
            if within, start != last {
              UnevenRoundedRectangle(
                topLeadingRadius: day == start ? 20 : 0, bottomLeadingRadius: day == start ? 20 : 0,
                bottomTrailingRadius: day == last ? 20 : 0, topTrailingRadius: day == last ? 20 : 0
              )
              .fill(.ink.opacity(0.1)).frame(height: 40)
            }
          }
          .overlay(alignment: .bottom) {
            if day == Self.today {
              Circle().fill(isEnd ? .onInk : .ink).frame(width: 4, height: 4).padding(.bottom, 4)
            }
          }
          .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityLabel(text(day, .dateTime.weekday(.wide).month(.wide).day()))
      .accessibilityAddTraits(within ? .isSelected : [])
    }

    private func choose(_ day: Date) {
      withAnimation(reduceMotion ? nil : TupaTokens.Motion.lead) {
        if ending, let start, day >= start {
          (end, ending) = (day, false)
        } else {
          // Another first day keeps the length, as a calendar does with an event. A last day before
          // the first one starts again.
          let length =
            if !ending, let start, let end {
              calendar.dateComponents([.day], from: start, to: end).day ?? 0
            } else { 0 }
          (start, end) = (day, calendar.date(byAdding: .day, value: length, to: day)!)
          ending = true
        }
      }
    }
  }
#endif
