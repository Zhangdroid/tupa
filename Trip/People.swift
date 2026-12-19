import PhotosUI
import SwiftUI
import UIKit

struct SettingsView: View {
  @Binding var profile: Profile
  @Environment(\.dismiss) private var dismiss
  @ViewState private var showOnboarding = false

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
  @ViewState private var expanded: UUID?
  @ViewState private var newName = ""

  var body: some View {
    NavigationStack {
      List {
        Section("Travelers") {
          ForEach(trip.travelers) { person in
            VStack(alignment: .leading, spacing: 12) {
              Button {
                withAnimation(.easeInOut(duration: 0.25)) {
                  expanded = expanded == person.id ? nil : person.id
                }
              } label: {
                HStack(spacing: 12) {
                  PersonAvatar(name: person.name, emoji: person.emoji, photo: person.photo)
                  Text(person.name).foregroundStyle(.primary)
                  Spacer()
                  Image(systemName: "chevron.down").font(.caption).foregroundStyle(.secondary)
                    .rotationEffect(.degrees(expanded == person.id ? 180 : 0))
                }.contentShape(Rectangle())
              }.buttonStyle(.plain)
              if expanded == person.id {
                PersonDetail(trip: $trip, personID: person.id)
                  .transition(.opacity.combined(with: .move(edge: .top)))
              }
            }.padding(.vertical, 5)
          }
          HStack {
            TextField("Name", text: $newName).tupaField()
            Button("Add") {
              let name = newName.trimmingCharacters(in: .whitespacesAndNewlines)
              guard !name.isEmpty else { return }
              trip.travelers.append(Traveler(name: name))
              newName = ""
            }
            .disabled(newName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
          }
        }
        Section { ShareTripButton(trip: trip) }
      }
      .scrollContentBackground(.hidden).navigationTitle("People")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
    }
  }
}

private struct PersonDetail: View {
  @Binding var trip: Trip
  let personID: UUID
  private var index: Int? { trip.travelers.firstIndex { $0.id == personID } }
  var body: some View {
    if let index {
      TextField("Name", text: $trip.travelers[index].name)
        .tupaField()
      HStack {
        ForEach(["🌿", "😊", "🐧", "🐱", "🦊", "🐻", "🌸", "☀️"], id: \.self) { emoji in
          Button(emoji) {
            trip.travelers[index].emoji = emoji
            trip.travelers[index].photo = nil
          }
          .buttonStyle(.borderless)
        }
      }
      PhotosPicker(
        selection: Binding(
          get: { nil },
          set: { item in
            guard let item else { return }
            Task {
              if let data = try? await item.loadTransferable(type: Data.self) {
                if let current = self.index { trip.travelers[current].photo = data }
              }
            }
          }), matching: .images
      ) { Label("Choose photo", systemImage: "photo") }
      Button(role: .destructive) {
        trip.travelers.remove(at: index)
      } label: {
        Label("Remove from trip", systemImage: "person.crop.circle.badge.minus")
      }.disabled(
        trip.travelers.count <= 1
          || trip.expenses.contains { $0.payer == personID || $0.participants.contains(personID) })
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
