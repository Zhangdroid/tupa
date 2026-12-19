import PhotosUI
import SwiftUI
import UIKit

struct SettingsView: View {
  @Binding var profile: Profile
  @Environment(\.dismiss) private var dismiss
  @ViewState private var showOnboarding = false
  @AppStorage("showLandmarkPhotos") private var showLandmarkPhotos = true

  var body: some View {
    NavigationStack {
      List {
        Section {
          NavigationLink {
            ProfileEditor(profile: $profile)
          } label: {
            Label {
              Text(profile.name.isEmpty ? "Your profile" : profile.name)
            } icon: {
              PersonAvatar(name: profile.name, emoji: profile.emoji, photo: profile.photo)
            }
          }
        }
        Section("Display") {
          Toggle(isOn: $showLandmarkPhotos) {
            Label {
              Text("Landmark photos")
            } icon: {
              Glyph("activity")
            }
          }
          Picker(selection: $profile.maps) {
            Text("Ask each time").tag("ask")
            Text("Apple Maps").tag("apple")
            Text("Google Maps").tag("google")
          } label: {
            Label {
              Text("Maps")
            } icon: {
              Glyph("map")
            }
          }
        }
        Section("Money") {
          SettlementOptions(selection: $profile.settleCurrency, fallback: "").padding(.vertical, 6)
          NavigationLink {
            RateLookup()
          } label: {
            Label {
              Text("Exchange rates")
            } icon: {
              Glyph("money")
            }
          }
        }
        Section("AI assistant") {
          Label {
            Text("Plan with your own AI assistant")
          } icon: {
            Glyph("ideas")
          }
          Text(
            "Tupa has no AI service. Share trip details with an assistant you choose, then import its plan."
          )
          .font(.footnote).foregroundStyle(.secondary)
        }
        Section("About") {
          Button {
            showOnboarding = true
          } label: {
            Label {
              Text("Welcome to Tupa")
            } icon: {
              Glyph("flight")
            }
          }
          LabeledContent {
            Text("0.1.0")
          } label: {
            Label {
              Text("Version")
            } icon: {
              Glyph("info")
            }
          }
        }
      }
      .scrollContentBackground(.hidden).navigationTitle("Settings")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
      .sheet(isPresented: $showOnboarding) { OnboardingView(profile: $profile) }
    }
  }
}

struct PeopleView: View {
  @Binding var trip: Trip
  @Environment(\.dismiss) private var dismiss
  @Environment(\.accessibilityReduceMotion) private var reduce
  @ViewState private var expanded: UUID?
  @ViewState private var adding = false
  @ViewState private var removing: Traveler?
  @ViewState private var name = ""
  @ViewState private var emoji = "🌿"
  @FocusState private var focused: Bool
  private var motion: Animation? { reduce ? nil : .smooth(duration: 0.38) }
  private var trimmed: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

  var body: some View {
    NavigationStack {
      ScrollViewReader { reader in
        ScrollView {
          VStack(alignment: .leading, spacing: 20) {
            ZStack(alignment: .bottomLeading) {
              CoverView(trip: trip)
              LinearGradient(
                colors: [.clear, .black.opacity(0.67)], startPoint: .top, endPoint: .bottom)
              VStack(alignment: .leading, spacing: 6) {
                Text(trip.dateLine).font(.custom("Tupa-Strong", size: 11)).tracking(0.8).textCase(
                  .uppercase
                ).lineLimit(1)
                Text(trip.title).font(.custom("Tupa-Display", size: 27)).lineLimit(2)
                  .minimumScaleFactor(0.8)
              }.foregroundStyle(.white).padding(18)
            }.frame(height: 158).clipShape(.rect(cornerRadius: 24))
            HStack {
              Text(trip.travelers.count == 1 ? "1 traveler" : "\(trip.travelers.count) travelers")
                .font(.custom("Tupa-Display", size: 23)).accessibilityAddTraits(.isHeader)
              Spacer()
              Button {
                withAnimation(motion) {
                  adding.toggle()
                  expanded = nil
                  if adding {
                    emoji = FaceStrip.faces[trip.travelers.count % FaceStrip.faces.count]
                  }
                }
              } label: {
                HStack(spacing: 5) {
                  ActionLine(adding ? "close" : "plus", 17)
                  Text(adding ? "Cancel" : "Add").font(.custom("Tupa-Strong", size: 15))
                }.frame(minHeight: 30)
              }.buttonStyle(.glass)
            }
            if adding {
              VStack(spacing: 12) {
                HStack(spacing: 10) {
                  PersonAvatar(name: name, emoji: emoji, photo: nil, size: 44)
                  TextField("Traveler name", text: $name).focused($focused).submitLabel(.done)
                    .onSubmit { add() }
                  Button {
                    add()
                  } label: {
                    ActionLine("check", 20).frame(width: 30, height: 30)
                  }
                  .buttonStyle(.glass).buttonBorderShape(.circle).disabled(trimmed.isEmpty)
                  .accessibilityLabel("Save traveler")
                }
                FaceStrip(selected: emoji) { emoji = $0 }
              }.padding(14).background(.primary.opacity(0.055), in: .rect(cornerRadius: 22))
                .onAppear { focused = true }.transition(.opacity)
            }
            VStack(spacing: 0) {
              ForEach(trip.travelers) { person in
                row(person).id(person.id)
                if person.id != trip.travelers.last?.id { Divider().padding(.leading, 60) }
              }
            }.padding(.horizontal, 14).background(
              .primary.opacity(0.045), in: .rect(cornerRadius: 24))
            ShareLink(item: trip, preview: SharePreview(trip.title)) {
              HStack(spacing: 9) {
                ActionLine("share", 19)
                Text("Share a trip copy").font(.custom("Tupa-Strong", size: 16))
              }.frame(maxWidth: .infinity, minHeight: 36)
            }.buttonStyle(.glass)
          }.padding(.horizontal, 18).padding(.vertical, 14)
        }.scrollDismissesKeyboard(.interactively)
          .onChange(of: expanded) { _, id in
            if let id { withAnimation(motion) { reader.scrollTo(id, anchor: .center) } }
          }
      }
      .navigationTitle("People").navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .confirmationAction) {
          Button("Done", systemImage: "checkmark") { dismiss() }.tint(.primary)
        }
      }
      .alert(
        "Remove traveler?",
        isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
        presenting: removing
      ) { person in
        Button("Remove", role: .destructive) {
          withAnimation(motion) {
            expanded = nil
            trip.travelers.removeAll { $0.id == person.id }
          }
        }
        Button("Cancel", role: .cancel) {}
      } message: { person in
        Text("Remove \(person.name) from this trip?")
      }
    }
  }

  private func add() {
    guard !trimmed.isEmpty else { return }
    let person = Traveler(name: trimmed, emoji: emoji)
    withAnimation(motion) {
      trip.travelers.append(person)
      adding = false
      name = ""
    }
  }

  private func row(_ person: Traveler) -> some View {
    let open = expanded == person.id
    let expenses = trip.expenses.filter {
      $0.payer == person.id || $0.participants.contains(person.id)
    }
    return VStack(spacing: 0) {
      Button {
        withAnimation(motion) {
          adding = false
          expanded = open ? nil : person.id
        }
      } label: {
        HStack(spacing: 13) {
          PersonAvatar(name: person.name, emoji: person.emoji, photo: person.photo, size: 46)
          VStack(alignment: .leading, spacing: 3) {
            Text(person.name).font(.custom("Tupa-Strong", size: 17)).lineLimit(2)
            if !expenses.isEmpty {
              Text(expenses.count == 1 ? "1 expense" : "\(expenses.count) expenses").font(
                .custom("Tupa-Text", size: 13)
              ).foregroundStyle(.secondary)
            }
          }
          Spacer()
          ActionLine("down", 16).foregroundStyle(.secondary).rotationEffect(
            .degrees(open ? 180 : 0))
        }.padding(.vertical, 12).contentShape(Rectangle())
      }.buttonStyle(.plain).accessibilityValue(open ? "Expanded" : "Collapsed")
      if open {
        PersonDetail(
          person: Binding(
            get: { trip.travelers.first(where: { $0.id == person.id }) ?? person },
            set: { updated in
              if let i = trip.travelers.firstIndex(where: { $0.id == person.id }) {
                trip.travelers[i] = updated
              }
            }), canRemove: trip.travelers.count > 1 && expenses.isEmpty
        ) { removing = person }
        .padding(.bottom, 14).transition(.opacity.combined(with: .offset(y: reduce ? 0 : -6)))
      }
    }
  }
}

private struct FaceStrip: View {
  static let faces = ["🐧", "🌿", "😊", "🐱", "🦊", "🐻", "🌸", "☀️", "🐨", "🦋", "🌈", "🐸"]
  let selected: String
  let choose: (String) -> Void
  var body: some View {
    ScrollView(.horizontal) {
      HStack(spacing: 4) {
        ForEach(Self.faces, id: \.self) { face in
          Button {
            choose(face)
          } label: {
            Text(face).font(.title2).frame(width: 44, height: 44)
              .background(.primary.opacity(selected == face ? 0.11 : 0), in: .circle)
          }.buttonStyle(.plain).accessibilityAddTraits(selected == face ? .isSelected : [])
        }
      }
    }.scrollIndicators(.hidden)
  }
}

private struct PersonDetail: View {
  @Binding var person: Traveler
  let canRemove: Bool
  let remove: () -> Void
  @ViewState private var selection: PhotosPickerItem?
  @ViewState private var draft = ""
  @Environment(\.accessibilityReduceMotion) private var reduce
  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      TextField("Name", text: $draft).tupaField()
        .onAppear { draft = person.name }
        .onChange(of: draft) { _, value in
          let clean = value.trimmingCharacters(in: .whitespacesAndNewlines)
          if !clean.isEmpty { person.name = clean }
        }
      FaceStrip(selected: person.photo == nil ? person.emoji : "") { face in
        withAnimation(reduce ? nil : .smooth) {
          selection = nil
          person.photo = nil
          person.emoji = face
        }
      }
      HStack {
        PhotosPicker(selection: $selection, matching: .images) {
          HStack(spacing: 6) {
            ActionLine("photos", 18)
            Text("Choose photo")
          }.font(.subheadline).frame(minHeight: 32)
        }.buttonStyle(.glass).task(id: selection) {
          if let data = try? await selection?.loadTransferable(type: Data.self), !Task.isCancelled {
            person.photo = data
          }
        }
        Spacer()
        if canRemove {
          Button(role: .destructive, action: remove) {
            ActionLine("trash", 19).frame(width: 44, height: 44)
          }.accessibilityLabel("Remove from trip")
        }
      }
    }
  }
}

struct ProfileEditor: View {
  @Binding var profile: Profile
  @Environment(\.dismiss) private var dismiss
  @ViewState private var selection: PhotosPickerItem?
  @ViewState private var showingCamera = false
  private let faces = ["🐧", "🌿", "😊", "🐱", "🦊", "🐻", "🌸", "☀️", "🐨", "🦋", "🌈", "🐸"]
  var body: some View {
    Form {
      Section {
        HStack {
          Spacer()
          PersonAvatar(name: profile.name, emoji: profile.emoji, photo: profile.photo, size: 88)
          Spacer()
        }
        TextField("Name", text: $profile.name).tupaField().textContentType(.name)
      }
      Section("Choose an avatar") {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 6)) {
          ForEach(faces, id: \.self) { face in
            Button(face) {
              profile.emoji = face
              profile.photo = nil
            }
            .font(.title2).frame(minWidth: 44, minHeight: 44)
            .overlay(
              Circle().stroke(
                profile.emoji == face && profile.photo == nil ? Color.accentColor : .clear,
                lineWidth: 2))
          }
        }
        PhotosPicker(selection: $selection, matching: .images) {
          Label("Choose from library", systemImage: "photo")
        }
        .onChange(of: selection) { _, item in
          Task { profile.photo = try? await item?.loadTransferable(type: Data.self) }
        }
        if UIImagePickerController.isSourceTypeAvailable(.camera) {
          Button {
            showingCamera = true
          } label: {
            Label("Take a photo", systemImage: "camera")
          }
        }
      }
    }
    .scrollContentBackground(.hidden).navigationTitle("Profile").navigationBarTitleDisplayMode(
      .inline
    )
    .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
    .sheet(isPresented: $showingCamera) { CameraPicker { profile.photo = $0 } }
  }
}

struct PersonAvatar: View {
  let name: String
  let emoji: String
  let photo: Data?
  var size: CGFloat = 42
  private var backdrop: Color {
    switch emoji {
    case "🌿", "🐸", "🐨": Color(red: 0.85, green: 0.94, blue: 0.88)
    case "🐱", "🦊", "🐻", "☀️", "😊": Color(red: 1, green: 0.91, blue: 0.79)
    case "🌸", "🦋", "🌈": Color(red: 0.95, green: 0.88, blue: 0.96)
    default: Color(red: 0.88, green: 0.94, blue: 0.97)
    }
  }
  var body: some View {
    Group {
      if let photo, let image = UIImage(data: photo) {
        Image(uiImage: image).resizable().scaledToFill()
      } else {
        Text(emoji.isEmpty ? String(name.prefix(1)) : emoji).font(.system(size: size * 0.52))
          .foregroundStyle(.black.opacity(0.78))
      }
    }
    .frame(width: size, height: size).background(backdrop)
    .clipShape(Circle())
    .accessibilityLabel(name.isEmpty ? "Avatar" : name)
  }
}
