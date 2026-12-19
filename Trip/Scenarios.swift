import SwiftUI

private struct TripNow: EnvironmentKey { static var defaultValue: Date { Date() } }
extension EnvironmentValues {
  var tripNow: Date {
    get { self[TripNow.self] }
    set { self[TripNow.self] = newValue }
  }
}

#if DEBUG
  struct ScenarioHandle: View {
    var active: String
    var select: (Scenario) -> Void
    @ViewState private var open = false
    @ViewState private var offset = CGSize.zero
    @GestureState private var drag = CGSize.zero
    var body: some View {
      GeometryReader { proxy in
        Button {
          open = true
        } label: {
          Capsule().fill(active == "real" ? Color.secondary : Color.accentColor)
            .frame(width: 8, height: 32).shadow(color: .white.opacity(0.6), radius: 1)
            .padding(.leading, 4).frame(width: 44, height: 44, alignment: .leading).contentShape(
              Rectangle())
        }.buttonStyle(.plain).accessibilityLabel("Scenarios")
          .position(
            x: min(max(22, 22 + offset.width + drag.width), proxy.size.width - 22),
            y: min(
              max(22, proxy.size.height - 110 + offset.height + drag.height), proxy.size.height - 22
            )
          )
          .simultaneousGesture(
            DragGesture(minimumDistance: 5, coordinateSpace: .global)
              .updating($drag) { value, state, _ in state = value.translation }
              .onEnded { value in
                offset.width = min(
                  proxy.size.width - 44, max(0, offset.width + value.translation.width))
                offset.height = min(
                  88, max(132 - proxy.size.height, offset.height + value.translation.height))
              })
      }
      .sheet(isPresented: $open) {
        NavigationStack {
          List {
            Section("Data") { ForEach(Scenario.all.prefix(4)) { row($0) } }
            Section("One trip, Tokyo and Kyoto, on a given day") {
              ForEach(Scenario.all.dropFirst(4)) { row($0) }
            }
          }.navigationTitle("Scenarios")
            .toolbar { Button("Done") { open = false } }
        }
      }
    }
    private func row(_ scenario: Scenario) -> some View {
      Button {
        open = false
        select(scenario)
      } label: {
        Label(scenario.label, systemImage: active == scenario.id ? "checkmark" : "clock")
      }.foregroundStyle(active == scenario.id ? Color.accentColor : .primary)
    }
  }
#endif
