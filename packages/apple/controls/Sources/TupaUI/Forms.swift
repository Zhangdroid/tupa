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
          .scrollEdgeEffectStyle(.soft, for: .top)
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
  public struct FormSheet<Content: View, Below: View>: View {
    let title: String
    let labels: FormLabels
    /// Why nothing can be changed, or nil if it can.
    let locked: String?
    /// Everything that is needed is there. Until then the main button is dim. It still says what is
    /// missing.
    let ready: Bool
    /// The keyboard that comes up together with the sheet, or nil if nothing is typed at first.
    let keyboard: UIKeyboardType?
    let save: () throws -> String?
    let delete: (() -> Void)?
    let content: Content
    /// What stays in use while the fields are locked, such as a file to open.
    let below: Below
    @Environment(\.dismiss) private var dismiss
    @State private var problem: String?
    /// Counts the problems shown, so each one stays for its own time.
    @State private var told = 0

    public init(
      _ title: String, labels: FormLabels, locked: String? = nil, ready: Bool = true,
      keyboard: UIKeyboardType? = nil, save: @escaping () throws -> String?,
      delete: (() -> Void)? = nil, @ViewBuilder content: () -> Content,
      @ViewBuilder below: () -> Below = { EmptyView() }
    ) {
      self.title = title
      self.labels = labels
      self.locked = locked
      (self.ready, self.keyboard) = (ready, keyboard)
      self.save = save
      self.delete = delete
      self.content = content()
      self.below = below()
    }

    public var body: some View {
      NavigationStack {
        Form {
          if let locked {
            Section { Text(locked).foregroundStyle(.muted) }.listRowBackground(Color.clear)
          }
          Group { content }.disabled(locked != nil).listRowBackground(Rectangle().fill(.formField))
          below.listRowBackground(Rectangle().fill(.formField))
          if let delete, locked == nil {
            Section {
              Button(labels.delete, role: .destructive) {
                dismiss()
                delete()
              }
              .foregroundStyle(.danger)
            }
            .listRowBackground(Rectangle().fill(.formField))
          }
        }
        .font(tupaFont(17))
        .foregroundStyle(.ink)
        .scrollContentBackground(.hidden)
        .scrollEdgeEffectStyle(.soft, for: .top)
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
          // The bar keeps the color a button came with. So a new button comes once the form is ready,
          // or its dark sign would lie on the dim ground of the one that waited.
          if locked == nil {
            if ready { saving } else { saving }
          }
        }
      }
      .tint(.ink)
      .background { if let keyboard { KeyboardFirst(type: keyboard).frame(width: 0, height: 0) } }
      .glassSheet(calm: true)
    }

    private var saving: some ToolbarContent {
      ToolbarItem(placement: .confirmationAction) {
        Button(action: submit) {
          IconLabel(labels.save, .check, size: 26).foregroundStyle(ready ? .onInk : .muted)
        }
        .buttonStyle(.glassProminent)
        .waits(!ready)
      }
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

  /// The name of a group of fields, the same above a section of a list and above fields of its own.
  public struct FormCaption: View {
    let text: String
    public init(_ text: String) { self.text = text }
    public var body: some View {
      Text(text).font(tupaFont(14, .semibold, relativeTo: .footnote)).foregroundStyle(.muted)
        .textCase(nil).accessibilityAddTraits(.isHeader)
    }
  }

  extension View {
    /// Dims the main button of a form while something is missing. Give its sign the muted color then.
    public func waits(_ waits: Bool) -> some View {
      tint(.ink.opacity(waits ? 0.1 : 1)).animation(TupaTokens.Motion.lift, value: waits)
    }
    /// Brings up the keyboard together with the sheet. The first field takes it over as it appears.
    public func keyboardFirst(_ type: UIKeyboardType = .default) -> some View {
      background { KeyboardFirst(type: type).frame(width: 0, height: 0) }
    }
  }

  /// SwiftUI gives a field the keyboard only after its sheet has come to rest, which makes two
  /// movements out of one.
  private struct KeyboardFirst: UIViewRepresentable {
    let type: UIKeyboardType
    final class First: UITextField {
      private var asked = false
      override func didMoveToWindow() {
        super.didMoveToWindow()
        if window != nil, !asked { asked = becomeFirstResponder() }
      }
    }
    func makeUIView(context: Context) -> First {
      let field = First()
      field.keyboardType = type
      field.isAccessibilityElement = false
      field.alpha = 0.02
      return field
    }
    func updateUIView(_ field: First, context: Context) {}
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
          .onGlass(.regular, in: .capsule)
          .padding(.bottom, 10)
          .transition(.move(edge: .bottom).combined(with: .opacity))
          .task(id: told) {
            try? await Task.sleep(for: .seconds(noticeSecondsForTests ?? 6))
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
