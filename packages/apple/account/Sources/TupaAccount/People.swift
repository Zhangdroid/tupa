#if os(iOS)
  import SwiftUI
  import TupaIcons
  import TupaTokens
  import TupaUI

  /// Who has an account here, for the one who runs the server. Put it in a card.
  public struct PeopleSection: View {
    @Environment(AccountStore.self) private var account
    @State private var people: [ServerPerson]?
    public init() {}

    public var body: some View {
      if let user = account.user, user.admin == true {
        let count = people?.count ?? 0
        Fold(
          Text(accountText("People on this server")),
          summary: people == nil
            ? Text(verbatim: " ")
            : Text(count > 1 ? accountText("\(count) people") : accountText("Only you")),
          icon: .person, lit: count > 1
        ) {
          PeopleList($people)
        }
        // The line above has to know how many there are before someone opens the list.
        .task(id: user.id) { people = try? await account.people() }
      }
    }
  }

  /// The people themselves, with a way to remove one. It asks the server when it appears.
  public struct PeopleList: View {
    @Binding var people: [ServerPerson]?
    @Environment(AccountStore.self) private var account
    @State private var leaving: ServerPerson?
    @State private var problem: LocalizedStringResource?
    public init(_ people: Binding<[ServerPerson]?>) { _people = people }

    public var body: some View {
      let others = (people ?? []).filter { $0.id != account.user?.id }
      VStack(alignment: .leading, spacing: 12) {
        Text(problem ?? hint(isAlone: people != nil && others.isEmpty))
          .font(tupaFont(15, relativeTo: .subheadline))
          .foregroundStyle(problem == nil ? .muted : .danger).contentTransition(.opacity)
          .fixedSize(horizontal: false, vertical: true)
        ForEach(others) { person in
          PersonRow(person: person) { leaving = person }
            // Whoever leaves is gone before the next one moves into their place.
            .transition(
              .asymmetric(
                insertion: .opacity.combined(with: .scale(scale: 0.96)),
                removal: .opacity.animation(.easeOut(duration: 0.12))))
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .animation(TupaTokens.Motion.morph, value: people?.map(\.id))
      .task {
        do {
          people = try await account.people()
          problem = nil
        } catch where people == nil && !Task.isCancelled {
          problem = explain(error)
        } catch {}
      }
      .sheet(item: $leaving) { person in
        RemovePersonSheet(person: person) { removed in
          if removed {
            people?.removeAll { $0.id == person.id }
          } else if let index = people?.firstIndex(where: { $0.id == person.id }) {
            people?[index].leaving = true
          }
        }
      }
    }

    private func hint(isAlone: Bool) -> LocalizedStringResource {
      isAlone
        ? accountText("People you invite, for example to a trip, appear here.")
        : accountText("You see who is here and how much space they use, not what they keep.")
    }
  }

  private struct PersonRow: View {
    let person: ServerPerson
    let remove: () -> Void
    @Environment(\.locale) private var locale
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
      let layout =
        typeSize.isAccessibilitySize
        ? AnyLayout(VStackLayout(alignment: .leading, spacing: 10))
        : AnyLayout(HStackLayout(alignment: .top, spacing: 12))
      layout {
        PersonAvatar(person: person, size: TupaTokens.Size.touch)
        VStack(alignment: .leading, spacing: 4) {
          Text(verbatim: person.name).font(tupaFont(17, .medium))
          Group {
            // A long address breaks after the @ rather than inside a word.
            Text(verbatim: person.email.replacing("@", with: "@\u{200B}"))
              .accessibilityLabel(Text(verbatim: person.email))
            Text(arrival)
            if let names = quoted(person.opens, locale) { Text(accountText("Can open \(names)")) }
            Text(space)
          }
          .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        Button(action: remove) { TupaIconView(.trash).frame(width: 20, height: 20) }
          .buttonStyle(SoftButton())
          .accessibilityLabel(Text(accountText("Remove \(person.name)")))
      }
      .padding(.vertical, 4)
    }

    private var arrival: LocalizedStringResource {
      let thisYear = Calendar.current.isDate(person.since, equalTo: .now, toGranularity: .year)
      let format = Date.FormatStyle(locale: locale).month().day()
      let date = person.since.formatted(thisYear ? format : format.year())
      return person.cameWith.map { accountText("Came with your link to “\($0)”, \(date)") }
        ?? accountText("Joined \(date)")
    }

    private var space: LocalizedStringResource {
      if person.leaving { return accountText("Not fully removed yet") }
      return person.bytes == 0
        ? accountText("No files") : accountText("\(fileSize(person.bytes, locale)) of files")
    }
  }

  /// “Kyoto” and “Lisbon”.
  private func quoted(_ titles: [String], _ locale: Locale) -> String? {
    if titles.isEmpty { return nil }
    return titles.map { String(localized: accountText("“\($0)”")) }
      .formatted(.list(type: .and).locale(locale))
  }

  private func fileSize(_ bytes: Int64, _ locale: Locale) -> String {
    bytes.formatted(.byteCount(style: .file).locale(locale))
  }

  private struct RemovePersonSheet: View {
    let person: ServerPerson
    /// Whether they are gone, or the removal has only begun.
    let onChange: (_ removed: Bool) -> Void
    @Environment(AccountStore.self) private var account
    @Environment(\.locale) private var locale
    @Environment(\.dismiss) private var dismiss

    var body: some View {
      ErasingSheet(
        title: accountText("Remove \(person.name)"),
        hold: accountText("Hold to remove for good"), busy: accountText("Removing"),
        passkeyOnly: accountText(
          "Your account has no password. Remove people in a browser, in the settings of your Tupa."),
        uploading: accountText(
          "They have no access any more, but a file of theirs is still on its way. Hold again in a while to finish."
        ),
        erase: erase
      ) {
        Text(
          person.bytes == 0
            ? accountText(
              "This erases the account of \(person.name) and everything they keep in every Tupa app on this server. Nobody can bring it back."
            )
            : accountText(
              "This erases the account of \(person.name) and everything they keep in every Tupa app on this server, with \(fileSize(person.bytes, locale)) of files. Nobody can bring it back."
            ))
        if person.sharing == 1 {
          Text(
            accountText(
              "They share one thing with others, such as a trip. It is gone for those people too."))
        } else if person.sharing > 1 {
          Text(
            accountText(
              "They share \(person.sharing) things with others, such as trips. Those are gone for those people too."
            ))
        }
        if let lost = quoted((person.losing ?? []).compactMap(\.title), locale) {
          Text(accountText("You lose \(lost) too, because it belongs to them."))
        }
        if !person.zones.isEmpty {
          Text(
            accountText(
              "They leave \(shared). What they added there stays."
            ))
        }
        Text(
          accountText(
            "All invitation links you sent before stop working, so that they can’t come back through one."
          ))
        Text(accountText("If they want to keep anything, ask them to download a copy first."))
      }
    }

    private var shared: String {
      quoted(person.zones.compactMap(\.title), locale)
        ?? String(localized: accountText("what you share with them"))
    }

    private func erase(_ password: String) async throws {
      do { try await account.remove(person, password: password) } catch {
        switch error as? AccountError {
        case .rejected(409, _), .rejected(503, _): onChange(false)
        default: break
        }
        throw error
      }
      dismiss()
      onChange(true)
    }
  }
#endif
