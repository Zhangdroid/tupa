#if os(iOS)
  import PhotosUI
  import SwiftUI
  import TupaTokens
  import TupaUI

  /// The face or photo of the person, and their name. A face counts at once, the name when it is
  /// saved. A new photo is cut out in the same place where it will be shown.
  public struct PersonSheet: View {
    @Environment(AccountStore.self) private var account
    @Environment(Preferences.self) private var preferences
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var item: PhotosPickerItem?
    @State private var picture: UIImage?
    @State private var crop = Crop(x: 0.5, y: 0.5, zoom: 1)
    @State private var name = ""
    @State private var nods = 0
    @State private var problem: LocalizedStringResource?
    @State private var busy = false
    @FocusState private var typing: Bool
    @Environment(\.dynamicTypeSize) private var typeSize
    public init() {}

    public var body: some View {
      ScrollViewReader { pages in
        ScrollView {
          ZStack(alignment: .top) {
            if let picture {
              cut(picture).transition(.page(.deeper, reduceMotion: reduceMotion))
            } else {
              person.transition(.page(.back, reduceMotion: reduceMotion))
            }
          }
          .padding(.horizontal, 20).padding(.vertical, 20)
          .frame(maxWidth: 440).frame(maxWidth: .infinity)
          .disabled(busy)
          .id("person")
        }
        .scrollBounceBehavior(.basedOnSize)
        .scrollDismissesKeyboard(.interactively)
        // When the keyboard comes, the name and the button stay in view and the faces give way.
        .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { _ in
          guard typing, !typeSize.isAccessibilitySize else { return }
          withAnimation(reduceMotion ? nil : TupaTokens.Motion.morph) {
            pages.scrollTo("person", anchor: .bottom)
          }
        }
      }
      .scrolls(
        below: SheetTitle(
          String(localized: accountText("About you")), close: String(localized: accountText("Cancel")))
      )
      .foregroundStyle(.ink).tint(.ink)
      .presentationDetents([.large])
      .glassSheet()
      .interactiveDismissDisabled(picture != nil)
      .animation(reduceMotion ? .easeOut(duration: 0.12) : TupaTokens.Motion.morph, value: picture)
      .sensoryFeedback(.error, trigger: problem == nil) { _, isFine in !isFine }
      // It is about what was typed before.
      .onChange(of: name) { problem = nil }
      .onAppear { name = account.user?.name ?? "" }
      .task(id: item) {
        guard let item else { return }
        problem = nil
        guard let data = try? await item.loadTransferable(type: Data.self),
          let next = await PhotoCut.read(data)
        else {
          if !Task.isCancelled {
            problem = accountText("This photo cannot be opened. Try another.")
            self.item = nil
          }
          return
        }
        (picture, crop) = (next, .first(in: next.size))
        self.item = nil
      }
    }

    private var person: some View {
      VStack(spacing: 18) {
        AccountAvatar(size: 128, nods: nods)
          .onTapGesture { nods += 1 }
          .arrives(0)
        faces.arrives(1)
        photos.arrives(2)
        TextField(text: $name, prompt: hint(Text(accountText("Name")))) { Text(accountText("Name")) }
          .textContentType(.name).submitLabel(.done)
          .focused($typing)
          .modifier(FieldShape(focused: typing))
          .onSubmit(rename)
          .arrives(3)
        VStack(spacing: 10) {
          Button(action: rename) { Text(busy ? accountText("Saving") : accountText("Save")) }
            .buttonStyle(PrimaryButton())
          message
        }
        .arrives(4)
      }
    }

    /// Nothing is chosen while the photo shows.
    private var chosen: String? {
      preferences[.face]
        ?? (account.photo == nil ? PersonFace.first(for: account.user?.id ?? "") : nil)
    }

    private var faces: some View {
      LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 0), count: 6), spacing: 6) {
        ForEach(PersonFace.all, id: \.self) { face in
          let on = face == chosen
          Button { preferences[.face] = face } label: {
            Text(verbatim: face).font(.system(size: 27)).fixedSize()
              .scaleEffect(on && !reduceMotion ? 1.14 : 1)
              .frame(maxWidth: .infinity, minHeight: 50)
              .background {
                Circle().fill(.raised).shadow(color: .black.opacity(0.12), radius: 5, y: 2)
                  .opacity(on ? 1 : 0).scaleEffect(on || reduceMotion ? 1 : 0.6)
              }
              .contentShape(.rect)
          }
          .buttonStyle(.plain)
          .accessibilityAddTraits(on ? .isSelected : [])
        }
      }
      .padding(8)
      .background(.field, in: .rect(cornerRadius: 28, style: .continuous))
      .animation(TupaTokens.Motion.lift, value: chosen)
      .sensoryFeedback(.selection, trigger: chosen)
      .accessibilityElement(children: .contain)
      .accessibilityLabel(Text(accountText("Your face")))
    }

    private var photos: some View {
      let choose = PhotoLabel(isFirst: account.user?.photo == nil, loading: item != nil)
      return VStack(spacing: 10) {
        if account.user?.photo != nil, preferences[.face] != nil {
          Button { preferences[.face] = nil } label: { Text(accountText("Use my photo")) }
            .buttonStyle(SoftButton())
        }
        PhotosPicker(selection: $item, matching: .images) { choose }
          .buttonStyle(SoftButton())
        if account.user?.photo != nil, preferences[.face] == nil {
          HoldButton(String(localized: accountText("Hold to remove")), small: true) {
            run { try await account.removePhoto() }
          }
        }
      }
      .animation(TupaTokens.Motion.morph, value: preferences[.face] == nil)
    }

    private func cut(_ picture: UIImage) -> some View {
      VStack(spacing: 18) {
        CropPhoto(
          picture: picture, crop: $crop, item: $item, label: Text(accountText("Your photo")),
          busy: busy, save: save)
        message
      }
    }

    /// The space is always there, so nothing moves when something is wrong.
    private var message: some View {
      Text(problem ?? " ")
        .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.danger)
        .lineLimit(2, reservesSpace: true).multilineTextAlignment(.center)
        .accessibilityHidden(problem == nil)
    }

    private func rename() {
      let next = name.trimmingCharacters(in: .whitespacesAndNewlines)
      typing = false
      guard !next.isEmpty else {
        problem = accountText("Enter your name.")
        return
      }
      guard next != account.user?.name else { return dismiss() }
      run {
        try await account.rename(String(next.prefix(100)))
        dismiss()
      }
    }

    private func save() {
      guard let picture else { return }
      let data = PhotoCut.cut(picture, crop)
      run {
        try await account.setPhoto(data)
        // A face would stand in front of it.
        preferences[.face] = nil
        self.picture = nil
      }
    }

    private func run(_ action: @escaping @MainActor () async throws -> Void) {
      guard !busy else { return }
      (busy, problem) = (true, nil)
      Task {
        do { try await action() } catch {
          problem = explain(error)
          AccessibilityNotification.Announcement(String(localized: explain(error))).post()
        }
        busy = false
      }
    }
  }

  /// The system builds this label outside the main actor, so it is made before.
  private struct PhotoLabel: View {
    let isFirst: Bool
    /// A photo may come from iCloud first, which takes a while.
    let loading: Bool
    var body: some View {
      HStack(spacing: 8) {
        TupaIconView(.photo).frame(width: 20, height: 20)
        Text(isFirst ? accountText("Choose a photo") : accountText("Choose another"))
      }
      .opacity(loading ? 0 : 1)
      .overlay { if loading { ProgressView().transition(.opacity) } }
      .animation(.easeOut(duration: 0.2), value: loading)
    }
  }
#endif
