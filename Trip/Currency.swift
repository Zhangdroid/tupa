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
