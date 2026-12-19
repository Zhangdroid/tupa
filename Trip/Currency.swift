import SwiftUI

struct CurrencyButton: View {
  @Binding var code: String
  @ViewState private var open = false
  @ViewState private var query = ""
  private static let codes = Locale.commonISOCurrencyCodes.sorted()
  var body: some View {
    Button {
      query = ""
      open = true
    } label: {
      HStack(spacing: 6) {
        Text(code).font(.custom("Tupa-Strong", size: 16))
        ActionLine("down", 14)
      }.frame(minHeight: 44)
    }.buttonStyle(.plain).accessibilityLabel("Currency, \(code)")
      .sheet(isPresented: $open) {
        NavigationStack {
          List(
            Self.codes.filter {
              query.isEmpty || $0.localizedCaseInsensitiveContains(query)
                || (Locale.current.localizedString(forCurrencyCode: $0) ?? "")
                  .localizedCaseInsensitiveContains(query)
            }, id: \.self
          ) { item in
            Button {
              code = item
              open = false
            } label: {
              HStack {
                Text(item).font(.headline).frame(width: 50, alignment: .leading)
                Text(Locale.current.localizedString(forCurrencyCode: item) ?? item).foregroundStyle(
                  .secondary)
                Spacer()
                if code == item { ActionLine("check", 18) }
              }.contentShape(Rectangle())
            }.buttonStyle(.plain)
          }.searchable(text: $query).navigationTitle("Currency").navigationBarTitleDisplayMode(
            .inline
          )
          .toolbar {
            ToolbarItem(placement: .cancellationAction) {
              Button("Cancel", systemImage: "xmark") { open = false }
            }
          }
        }
      }
  }
}

struct SettlementOptions: View {
  @Binding var selection: String?
  var fallback: String
  var allowReset = false
  @Environment(\.accessibilityReduceMotion) private var reduce
  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      HStack {
        ActionLine("coin", 21)
        Text("Settle up").font(.custom("Tupa-Strong", size: 16))
        Spacer()
        if allowReset {
          Button("Use default") { selection = nil }.font(.footnote).disabled(selection == nil)
        }
      }
      Picker(
        "Settle up",
        selection: Binding(
          get: { !(selection ?? fallback).isEmpty },
          set: { single in
            withAnimation(reduce ? nil : .smooth) {
              selection =
                single
                ? (fallback.isEmpty ? Locale.current.currency?.identifier ?? "USD" : fallback) : ""
            }
          })
      ) {
        Text("Original currencies").tag(false)
        Text("One currency").tag(true)
      }.pickerStyle(.segmented)
      if !(selection ?? fallback).isEmpty {
        HStack {
          ActionLine("flag", 18)
          Text("Settle in")
          Spacer()
          CurrencyButton(code: Binding(get: { selection ?? fallback }, set: { selection = $0 }))
        }
      }
    }
  }
}

struct RateLookup: View {
  @ViewState private var from = "USD"
  @ViewState private var to = "CNY"
  @ViewState private var result: RateQuote?
  @ViewState private var fetching = false
  @ViewState private var retry = 0
  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack {
        CurrencyButton(code: $from)
        Spacer()
        Button {
          (from, to) = (to, from)
        } label: {
          Image(systemName: "arrow.left.arrow.right").frame(width: 44, height: 44)
        }.accessibilityLabel("Swap currencies").buttonStyle(.plain)
        Spacer()
        CurrencyButton(code: $to)
      }
      if from == to {
        Text("Select two different currencies.")
      } else if fetching {
        ProgressView()
      } else if let result {
        Text(
          "1 \(from) = \(result.rate.formatted(.number.precision(.significantDigits(1...7)))) \(to)"
        ).font(.title3.bold()).monospacedDigit()
        Text("\(result.source) · \(result.date)").font(.caption).foregroundStyle(.secondary)
      } else {
        Text("Rate unavailable").foregroundStyle(.secondary)
      }
      Button("Refresh rate", systemImage: "arrow.clockwise") { retry += 1 }.disabled(
        fetching || from == to
      ).buttonStyle(.borderless)
    }.padding().navigationTitle("Exchange rates")
      .task(id: "\(from)\(to)\(retry)") {
        result = nil
        fetching = from != to
        guard from != to else { return }
        let quote = await RateRequest(from: from, to: to, day: "latest").fetch()
        guard !Task.isCancelled else { return }
        result = quote
        fetching = false
      }
    Spacer()
  }
}
