#if os(iOS)
  import SwiftUI
  import TupaTokens

  /// The texts that every form shares.
  public struct FormLabels {
    let cancel: String
    let save: String
    let delete: String
    let failed: String
    public init(cancel: String, save: String, delete: String, failed: String) {
      self.cancel = cancel
      self.save = save
      self.delete = delete
      self.failed = failed
    }
  }

  extension View {
    /// The look of every sheet: a large piece of glass, through which the page behind still glows.
    /// Its own color keeps text readable over any photo.
    public func glassSheet() -> some View {
      presentationDragIndicator(.visible)
        .presentationCornerRadius(TupaTokens.Radius.sheet)
        .presentationBackground {
          Color.clear
            .glassEffect(
              .regular.tint(.page.opacity(0.62)),
              in: .rect(cornerRadius: TupaTokens.Radius.sheet, style: .continuous)
            )
            .ignoresSafeArea()
        }
    }
  }

  /// A sheet to read or to change small things in at once. `actions` stand at its top right.
  public struct GlassSheet<Content: View, Actions: View>: View {
    let title: String
    let close: String
    let content: Content
    let actions: Actions
    @Environment(\.dismiss) private var dismiss

    public init(
      _ title: String, close: String, @ViewBuilder content: () -> Content,
      @ViewBuilder actions: () -> Actions = { EmptyView() }
    ) {
      (self.title, self.close) = (title, close)
      (self.content, self.actions) = (content(), actions())
    }

    public var body: some View {
      NavigationStack {
        content
          .toolbarTitleDisplayMode(.inline)
          .toolbar {
            ToolbarItem(placement: .principal) {
              Text(title).font(tupaFont(17, .semibold)).accessibilityAddTraits(.isHeader)
            }
            ToolbarItem(placement: .cancellationAction) {
              Button { dismiss() } label: { IconLabel(close, .close, size: 26) }
            }
            ToolbarItemGroup(placement: .topBarTrailing) { actions }
          }
      }
      .font(tupaFont(17)).foregroundStyle(.ink).tint(.ink)
      .glassSheet()
    }
  }

  /// A form in a sheet, with the same buttons in every app. `save` returns nil once everything is
  /// stored, or what is wrong. A form that failed stays open with everything in it.
  public struct FormSheet<Content: View>: View {
    let title: String
    let labels: FormLabels
    /// Why nothing can be changed, or nil if it can.
    let locked: String?
    let save: () throws -> String?
    let delete: (() -> Void)?
    let content: Content
    @Environment(\.dismiss) private var dismiss
    @State private var problem: String?
    /// Counts the problems shown, so each one stays for its own time.
    @State private var told = 0

    public init(
      _ title: String, labels: FormLabels, locked: String? = nil, save: @escaping () throws -> String?,
      delete: (() -> Void)? = nil, @ViewBuilder content: () -> Content
    ) {
      self.title = title
      self.labels = labels
      self.locked = locked
      self.save = save
      self.delete = delete
      self.content = content()
    }

    public var body: some View {
      NavigationStack {
        Form {
          if let locked {
            Section { Text(locked).foregroundStyle(.muted) }.listRowBackground(Color.clear)
          }
          Group { content }.disabled(locked != nil).listRowBackground(Color.field)
          if let delete, locked == nil {
            Section {
              Button(labels.delete, role: .destructive) {
                dismiss()
                delete()
              }
              .foregroundStyle(.danger)
            }
            .listRowBackground(Color.field)
          }
        }
        .font(tupaFont(17))
        .foregroundStyle(.ink)
        .scrollContentBackground(.hidden)
        .scrollDismissesKeyboard(.interactively)
        // Above the keyboard it is always in view, and it moves nothing in the form.
        .safeAreaInset(edge: .bottom, spacing: 0) {
          FormProblem(problem: $problem, told: told)
        }
        .animation(TupaTokens.Motion.morph, value: problem)
        .toolbarTitleDisplayMode(.inline)
        .toolbar {
          ToolbarItem(placement: .principal) {
            Text(title).font(tupaFont(17, .semibold)).accessibilityAddTraits(.isHeader)
          }
          ToolbarItem(placement: .cancellationAction) {
            Button(action: { dismiss() }) { IconLabel(labels.cancel, .close, size: 26) }
          }
          if locked == nil {
            ToolbarItem(placement: .confirmationAction) {
              Button(action: submit) {
                IconLabel(labels.save, .check, size: 26).foregroundStyle(.onInk)
              }
              .buttonStyle(.glassProminent)
            }
          }
        }
      }
      .tint(.ink)
      .glassSheet()
    }

    private func submit() {
      do {
        problem = try save()
        if problem == nil { return dismiss() }
      } catch {
        problem = labels.failed
      }
      AccessibilityNotification.Announcement(problem!).post()
      told += 1
    }
  }

  /// Says for a while what is wrong, on a piece of glass above the keyboard.
  public struct FormProblem: View {
    @Binding var problem: String?
    /// Counts the problems shown, so each one stays for its own time.
    let told: Int
    public init(problem: Binding<String?>, told: Int) { (_problem, self.told) = (problem, told) }
    public var body: some View {
      if let problem {
        Text(problem)
          .font(tupaFont(15, .medium, relativeTo: .subheadline)).foregroundStyle(.danger)
          .padding(.horizontal, 20).padding(.vertical, 12)
          .glassEffect(.regular, in: .capsule)
          .padding(.bottom, 10)
          .transition(.move(edge: .bottom).combined(with: .opacity))
          .task(id: told) {
            try? await Task.sleep(for: .seconds(6))
            if !Task.isCancelled { self.problem = nil }
          }
      }
    }
  }

  /// A day that may be missing. Days are read and written in UTC.
  public struct OptionalDateRow: View {
    let label: String
    let empty: String
    let clear: String
    let components: DatePickerComponents
    let range: PartialRangeFrom<Date>
    let suggestion: Date
    @Binding var date: Date?

    public init(
      _ label: String, date: Binding<Date?>, components: DatePickerComponents, empty: String,
      clear: String, suggestion: Date, from: Date = .distantPast
    ) {
      self.label = label
      self.empty = empty
      self.clear = clear
      self.components = components
      self.suggestion = suggestion
      range = from...
      _date = date
    }

    public var body: some View {
      HStack {
        Text(label)
        Spacer()
        if let value = date {
          DatePicker(
            label, selection: Binding(get: { value }, set: { date = $0 }), in: range,
            displayedComponents: components
          )
          .labelsHidden()
          .environment(\.timeZone, .gmt)
          Button { date = nil } label: { IconLabel(clear, .close, size: 22) }
            .buttonStyle(.borderless).foregroundStyle(.muted)
        } else {
          Button(empty) { date = max(suggestion, range.lowerBound) }
            .buttonStyle(.borderless).foregroundStyle(.muted)
        }
      }
    }
  }
#endif
