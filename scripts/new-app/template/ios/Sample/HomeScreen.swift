import SampleCore
import SwiftUI
import TupaAppUI
import TupaRecords
import TupaTime
import TupaTokens
import TupaUI

struct HomeScreen: View {
  @Environment(RecordStore.self) private var store
  @State private var form: Editing?
  private let days = Days(t)

  /// What the form is open for. A new item has nothing in it yet.
  private struct Editing: Identifiable {
    let id = UUID()
    var item: Item?
  }

  var body: some View {
    let items = Item.all(in: store.records)
    GeometryReader { area in
      ScrollView {
        VStack(alignment: .leading, spacing: 28) {
          header
          if items.isEmpty { empty(picture: area.size.height * 0.44) } else { list(items) }
          SyncNote(t)
        }
        // The last words end above the shade behind the plus.
        .padding(.horizontal, 20).padding(.top, 8).padding(.bottom, 44)
        .frame(minHeight: area.size.height, alignment: .top)
      }
      .scrollIndicators(.hidden)
      .scrollBounceBehavior(.basedOnSize)
    }
    .plusButton(t("nav.item")) { form = Editing() }
    .sheet(item: $form) { ItemForm(item: $0.item) }
  }

  private var header: some View {
    HStack {
      VStack(alignment: .leading, spacing: 0) {
        TimelineView(.everyMinute) { _ in
          Text(days.long(.today))
            .font(tupaFont(15, .semibold, relativeTo: .subheadline)).foregroundStyle(.muted)
        }
        Text(t("home.title")).font(tupaFont(38, .bold, relativeTo: .largeTitle)).tracking(-0.7)
          .accessibilityAddTraits(.isHeader)
      }
      Spacer()
      SettingsButton(t)
    }
  }

  @ViewBuilder private func list(_ items: [Item]) -> some View {
    // Every app greets with something true. Replace this line with yours.
    Sentence(t.pieces("home.count", ["count": items.count { $0.day == .today }])) { _ in
      EmptyView()
    }
    .font(tupaFont(20, relativeTo: .title3)).foregroundStyle(.muted)
    ForEach(Item.byDay(items), id: \.day) { group in
      VStack(alignment: .leading, spacing: 12) {
        Text(days.relative(group.day) ?? days.long(group.day))
          .font(tupaFont(20, .semibold, relativeTo: .title3)).accessibilityAddTraits(.isHeader)
        ForEach(group.items) { item in
          Button { form = Editing(item: item) } label: { row(item) }.buttonStyle(RowButton())
        }
      }
    }
  }

  private func row(_ item: Item) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(item.title).font(tupaFont(17, .semibold))
      if !item.notes.isEmpty { Text(item.notes).foregroundStyle(.muted) }
    }
    .multilineTextAlignment(.leading)
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(.horizontal, 20).padding(.vertical, 18)
    .background(.field, in: .rect(cornerRadius: TupaTokens.Radius.card, style: .continuous))
  }

  @ViewBuilder private func empty(picture: CGFloat) -> some View {
    // It gives way on a small phone, so that the button stays in full view.
    // It stands in the middle of what the title and the words leave.
    SceneSlot(.arch).frame(minHeight: 140, maxHeight: picture).frame(maxHeight: .infinity)
    VStack(alignment: .leading, spacing: 12) {
      Text(t("home.empty")).font(tupaFont(34, .bold, relativeTo: .largeTitle)).tracking(-0.6)
        .accessibilityAddTraits(.isHeader)
      Text(t("home.emptyBody")).foregroundStyle(.muted)
      Button(t("nav.item")) { form = Editing() }.buttonStyle(PrimaryButton()).padding(.top, 14)
    }
    .quietForScene()
  }
}
