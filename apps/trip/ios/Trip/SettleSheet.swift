import SwiftUI
import TripCore
import TupaAppUI
import TupaRecords
import TupaTime
import TupaTokens
import TupaUI
import TupaWorld

/// Which currency people settle in, at which rates, and what an amount is worth.
struct SettleSheet: View {
  let plan: TripPlan
  @Environment(RecordStore.self) private var store
  @Environment(Session.self) private var session
  @Environment(Toasts.self) private var toasts
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  private var settle: String? { plan.details.settleCurrency }
  private var home: String { preferences.homeCurrency }

  var body: some View {
    let needs = settle.map { plan.rateNeeds(for: $0) } ?? []
    GlassSheet(t("settle.title"), close: t("common.close")) {
      ScrollView {
        VStack(alignment: .leading, spacing: 18) {
          Segments(
            t("settle.title"),
            selection: Binding(
              get: { settle != nil },
              set: { save($0 ? settle ?? plan.details.currency ?? home : nil) }),
            items: [(false, t("settle.original")), (true, t("settle.one"))])
          Text(t(settle == nil ? "settle.originalHint" : "settle.oneHint"))
            .foregroundStyle(.muted).contentTransition(.opacity)
          if let settle {
            VStack(spacing: 0) {
              row(t("settle.in")) {
                CurrencyMenu(
                  selection: Binding(get: { settle }, set: { save($0) }),
                  likely: [plan.details.currency])
              }
              ForEach(needs, id: \.self) { need in
                let found = session.world.rate(from: need.from, to: settle, on: need.end)
                Rectangle().fill(.line).frame(height: 1)
                RateRow(
                  from: need.from, to: settle, found: found, typed: plan.details.rates?[need.from]
                ) { rate in
                  var rates = plan.details.rates ?? [:]
                  rates[need.from] = rate
                  save(settle, rates)
                }
                // A rate that arrives later fills the field.
                .id([need.from, settle, found.map { String($0) } ?? ""])
              }
            }
            .padding(.horizontal, 16)
            .background(.field, in: .rect(cornerRadius: 24, style: .continuous))
            .transition(.opacity)
          }
          Converter(plan: plan)
        }
        .padding(.horizontal, 20).padding(.top, 4).padding(.bottom, 24)
        .animation(reduceMotion ? nil : .smooth(duration: 0.38), value: settle)
      }
      .scrollBounceBehavior(.basedOnSize).scrollDismissesKeyboard(.interactively)
    }
    .presentationDetents([.fraction(0.72), .large])
    .task(id: needs) { await session.world.updateRates(needs) }
  }

  private func save(_ currency: String?, _ rates: [String: Double] = [:]) {
    do {
      try store.settle(plan.trip, in: currency, rates: rates)
    } catch {
      toasts.show(t("common.saveFailed"))
    }
  }
}

/// A name and its value. Where the value is typed, a tap anywhere in the row starts that, and the name
/// is read once, with the field. The field itself takes no tap before that: one beside the digits would
/// put the cursor in front of them, where nothing can be erased.
private func row(
  _ label: String, typing: FocusState<Bool>.Binding? = nil, @ViewBuilder _ value: () -> some View
) -> some View {
  HStack(spacing: 12) {
    Text(label).accessibilityHidden(typing != nil)
    Spacer(minLength: 8)
    value()
  }
  .frame(minHeight: 56)
  .contentShape(.rect)
  .gesture(
    TapGesture().onEnded { typing?.wrappedValue = true },
    including: typing == nil ? .subviews : .all)
}

extension View {
  /// For a number at the right of its field: a tap beside the digits starts after them, not before.
  func cursorAtTheEnd() -> some View { modifier(CursorAtTheEnd()) }
}

private struct CursorAtTheEnd: ViewModifier {
  @FocusState private var typing: Bool

  func body(content: Content) -> some View {
    content.focused($typing).allowsHitTesting(typing)
      .contentShape(.rect).onTapGesture { typing = true }
  }
}

/// What one unit is worth. Typing takes the place of the rate that was found.
private struct RateRow: View {
  let from: String
  let to: String
  let found: Double?
  let typed: Double?
  let change: (Double?) -> Void
  @State private var text: String
  @FocusState private var typing: Bool

  init(
    from: String, to: String, found: Double?, typed: Double?, change: @escaping (Double?) -> Void
  ) {
    (self.from, self.to, self.found, self.typed, self.change) = (from, to, found, typed, change)
    _text = State(initialValue: typed.map(Self.short) ?? found.map(Self.short) ?? "")
  }

  private var value: Double? {
    Double(text.trimmingCharacters(in: .whitespaces).replacing(",", with: "."))
      .flatMap { $0 > 0 && $0.isFinite ? $0 : nil }
  }
  private var blank: Bool { text.trimmingCharacters(in: .whitespaces).isEmpty }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      row(t("settle.rate", ["from": from, "to": to]), typing: $typing) {
        TextField("", text: $text, prompt: Text(verbatim: "0").foregroundStyle(Color.muted))
          .accessibilityLabel(t("settle.rate", ["from": from, "to": to]))
          .keyboardType(.decimalPad).multilineTextAlignment(.trailing).monospacedDigit()
          .fontWeight(.semibold).focused($typing).allowsHitTesting(typing)
      }
      let wrong = !blank && value == nil
      Text(
        t(
          wrong
            ? "settle.wrong"
            : typed != nil ? "settle.typed" : found == nil ? "settle.missing" : "settle.found")
      )
      .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(wrong ? .danger : .muted)
      .padding(.bottom, 14)
    }
    .onChange(of: typing) { if !typing { save() } }
    // The sheet may close while the keyboard is up.
    .onDisappear { if typing { save() } }
  }

  /// An empty field goes back to the rate that was found.
  private func save() {
    let looked = found.map(Self.short) ?? ""
    if blank { text = looked }
    if !blank, value == nil { return }
    let next = blank || text == looked ? nil : value
    if next != typed { change(next) }
  }
  /// Without needless digits, and never as a bare 0.
  static func short(_ rate: Double) -> String {
    rate.formatted(
      .number.precision(.significantDigits(1...5)).grouping(.never)
        .locale(Locale(identifier: "en_US_POSIX")))
  }
}

/// What a price in the shop is in the money of home.
private struct Converter: View {
  let plan: TripPlan
  @Environment(Session.self) private var session
  @State private var from: String
  @State private var to: String
  @State private var text = ""
  @FocusState private var typing: Bool

  init(plan: TripPlan) {
    self.plan = plan
    let (home, from) = (preferences.homeCurrency, plan.details.currency ?? "USD")
    _from = State(initialValue: from)
    _to = State(initialValue: home != from ? home : from == "USD" ? "EUR" : "USD")
  }

  var body: some View {
    let day = Date.now.day(in: plan.timeZone)
    let need = WorldRateNeed(from: from, to: to, start: day, end: day)
    let rate = session.world.rate(from: from, to: to, on: day)
    let example = exampleAmount(rate: rate)
    let minor = parseAmount(text.isEmpty ? example : text, from)
    VStack(alignment: .leading, spacing: 12) {
      Text(t("settle.convert")).font(tupaFont(18, .semibold)).accessibilityAddTraits(.isHeader)
      VStack(spacing: 0) {
        row(t("settle.amount"), typing: $typing) {
          TextField("", text: $text, prompt: Text(verbatim: example).foregroundStyle(Color.muted))
            .accessibilityLabel(t("settle.amount"))
            .keyboardType(.decimalPad).multilineTextAlignment(.trailing).monospacedDigit()
            .focused($typing).allowsHitTesting(typing)
          CurrencyMenu(selection: $from, likely: [plan.details.currency])
        }
        Rectangle().fill(.line).frame(height: 1)
        row(t("settle.to")) { CurrencyMenu(selection: $to, likely: [plan.details.currency]) }
        Rectangle().fill(.line).frame(height: 1)
        Group {
          if let rate, let minor {
            HStack(spacing: 8) {
              Text(formats.money(minor, from) + " =").foregroundStyle(.muted)
              Spacer(minLength: 0)
              Text(formats.money(convert(minor, from, to: to, rate: rate), to))
                .font(tupaFont(24, .bold, relativeTo: .title2)).contentTransition(.numericText())
            }
            .monospacedDigit()
          } else {
            Text(rate == nil ? t("settle.noRate") : " ").foregroundStyle(.muted)
              .frame(maxWidth: .infinity, alignment: .leading)
          }
        }
        .frame(minHeight: 64)
        .animation(TupaTokens.Motion.lead, value: minor)
      }
      .padding(.horizontal, 16)
      .background(.field, in: .rect(cornerRadius: 24, style: .continuous))
    }
    .padding(.top, 6)
    .task(id: need) { await session.world.updateRates([need]) }
  }
}

/// Every currency. The likely ones come first.
struct CurrencyMenu: View {
  @Binding var selection: String
  let likely: [String?]

  var body: some View {
    var seen: Set<String> = []
    let near = ([selection] + likely + [preferences.homeCurrency, "USD", "EUR"])
      .compactMap(\.self).filter { seen.insert($0).inserted }
    let others = Locale.commonISOCurrencyCodes.filter { !near.contains($0) }
    return Picker(t("form.money"), selection: $selection) {
      Section { ForEach(near, id: \.self) { Text($0).tag($0) } }
      Section {
        ForEach(others, id: \.self) { code in
          Text(code + "   " + (formats.locale.localizedString(forCurrencyCode: code) ?? ""))
            .tag(code)
        }
      }
    }
    .labelsHidden().pickerStyle(.menu).fixedSize()
  }
}
