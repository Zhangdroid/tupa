import SwiftUI
import TripCore
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI

/// Who comes along. A person opens in place, to change the name or to leave the trip.
struct PeopleSheet: View {
  let plan: TripPlan
  @Environment(RecordStore.self) private var store
  @Environment(Toasts.self) private var toasts
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var opened: String?
  @State private var name = ""
  @State private var added = ""
  @FocusState private var adding: Bool

  private var motion: Animation? { reduceMotion ? nil : .smooth(duration: 0.38) }

  var body: some View {
    GlassSheet(t("form.people"), close: t("common.close")) {
      ScrollViewReader { reader in
        ScrollView {
          VStack(alignment: .leading, spacing: 18) {
            cover
            VStack(spacing: 0) {
              ForEach(Array(plan.people.enumerated()), id: \.element.id) { index, person in
                if index > 0 { Rectangle().fill(.line).frame(height: 1).padding(.leading, 60) }
                row(person, index).id(person.id)
              }
            }
            .padding(.horizontal, 14)
            .background(.field, in: .rect(cornerRadius: 24, style: .continuous))
            HStack(spacing: 12) {
              Face(added.isEmpty ? "+" : added, index: plan.people.count, side: 44)
              TextField(t("form.addPerson"), text: $added, prompt: hint("form.addPerson"))
                .focused($adding).submitLabel(.done).onSubmit(add)
              if !blank {
                Button(action: add) {
                  IconLabel(t("common.add"), .check, size: 20).foregroundStyle(.onInk)
                    .frame(width: 34, height: 34).background(.ink, in: .circle)
                }
                .transition(.scale(scale: 0.6).combined(with: .opacity))
              }
            }
            .padding(.horizontal, 14).frame(minHeight: 68)
            .background(.field, in: .rect(cornerRadius: 24, style: .continuous))
            .animation(TupaTokens.Motion.lift, value: blank)
          }
          .padding(.horizontal, 20).padding(.bottom, 24)
        }
        .scrollDismissesKeyboard(.interactively)
        .onChange(of: opened) { _, person in
          if let person { withAnimation(motion) { reader.scrollTo(person, anchor: .center) } }
        }
      }
    }
    .animation(motion, value: plan.people)
    .presentationDetents([.fraction(0.72), .large])
  }

  private var cover: some View {
    PhotoPicture(plan.photo) { SceneCover(plan.scene.rawValue, .wide) }
      .overlay {
        LinearGradient(
          colors: [.shade.opacity(0), .shade.opacity(0.72)], startPoint: .top, endPoint: .bottom)
      }
      .overlay(alignment: .bottomLeading) {
        VStack(alignment: .leading, spacing: 2) {
          Text(formats.caption(plan.trip)).font(tupaFont(13, .semibold, relativeTo: .caption))
          Text(plan.title).font(tupaFont(26, .bold, relativeTo: .title2)).tracking(-0.4)
        }
        .foregroundStyle(.onPhoto).padding(18)
      }
      .frame(height: 158)
      .clipShape(.rect(cornerRadius: 24, style: .continuous))
  }

  private func row(_ person: Person, _ index: Int) -> some View {
    let open = opened == person.id
    let count = plan.expenses.count { $0.purchase.involves(person.id) }
    return VStack(alignment: .leading, spacing: 0) {
      Button {
        // What was typed counts without another tap.
        if let before = plan.people.first(where: { $0.id == opened }) { rename(before) }
        withAnimation(motion) {
          name = person.name
          opened = open ? nil : person.id
        }
      } label: {
        HStack(spacing: 14) {
          Face(person.name, index: index, side: 46)
          VStack(alignment: .leading, spacing: 1) {
            Text(person.name).font(tupaFont(17, .semibold))
            Text(t("people.expenses", ["count": count]))
              .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
          }
          Spacer(minLength: 0)
          TupaIconView(.down).frame(width: 18, height: 18).foregroundStyle(.muted)
            .rotationEffect(.degrees(open ? 180 : 0))
        }
        .padding(.vertical, 11)
      }
      .buttonStyle(RowButton())
      if open {
        VStack(alignment: .leading, spacing: 10) {
          TextField(t("people.name"), text: $name, prompt: hint("people.name"))
            .submitLabel(.done)
            .padding(.horizontal, 16).frame(minHeight: 50)
            .background(.ink.opacity(0.06), in: .rect(cornerRadius: 16, style: .continuous))
            .onSubmit { rename(person) }
          if plan.people.count > 1 {
            if count > 0 {
              Text(t("people.kept")).font(tupaFont(14, relativeTo: .footnote))
                .foregroundStyle(.muted)
            } else {
              Button(t("form.remove", ["name": person.name])) { remove(person) }
                .buttonStyle(QuietButton()).foregroundStyle(.danger)
            }
          }
        }
        .padding(.bottom, 14)
        .transition(.opacity)
      }
    }
    .clipped()
  }

  private var blank: Bool { added.trimmingCharacters(in: .whitespaces).isEmpty }

  private func add() {
    if blank { return }
    attempt {
      try store.addPeople([added], to: plan.trip)
      added = ""
      adding = true
    }
  }
  private func rename(_ person: Person) {
    attempt {
      try store.rename(person, to: name, in: plan.trip)
      withAnimation(motion) { opened = nil }
    }
  }
  private func remove(_ person: Person) {
    attempt {
      let undo = try store.remove(person.id, from: plan.trip)
      toasts.show(t("common.deleted"), undoLabel: t("common.undo")) { try? undo() }
    }
  }
  private func attempt(_ action: () throws -> Void) {
    do { try action() } catch { toasts.show(t("common.saveFailed")) }
  }
}
