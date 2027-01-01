import HomeCore
import SwiftUI
import TupaAccount
import TupaAppUI
import TupaTokens
import TupaUI

/// How the server is doing. The sizes in the picture are the true ones: each grain in the arch is an
/// equal share of what fits.
struct ServerSheet: View {
  @Environment(ServerWatch.self) private var watch
  @State private var looking = false

  var body: some View {
    ScrollViewReader { page in
      scroll.onChange(of: watch.problems) { before, now in
        // The report that stood open was taller than a phone, so what is left would lie above.
        guard now.count < before.count else { return }
        withAnimation(TupaTokens.Motion.morph) {
          page.scrollTo(now.isEmpty ? Part.top : .problems, anchor: .top)
        }
      }
    }
    .scrolls(below: SheetTitle(t("house.server"), close: t("common.close")))
    .font(tupaFont(17)).foregroundStyle(.ink).tint(.ink)
    .glassSheet()
    .animation(TupaTokens.Motion.morph, value: watch.isAway)
    .animation(TupaTokens.Motion.morph, value: watch.problems)
    .task { await watch.look() }
  }

  private var scroll: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        if let status = watch.status {
          Details(status: status, again: again)
        } else if watch.isAway {
          VStack(alignment: .leading, spacing: 12) {
            Headline(t("server.unreachable"), size: 34)
            Text(t("server.retry")).foregroundStyle(.muted)
            again.padding(.top, 8)
          }
          .padding(.horizontal, 12)
          HeapArch(real: 0, shown: 0, isLit: false) { _ in }
        }
      }
      .padding(.horizontal, 14).padding(.top, 8).padding(.bottom, TupaTokens.Space.lg)
      .frame(maxWidth: 640).frame(maxWidth: .infinity)
      .id(Part.top)
    }
  }

  private var again: some View {
    Button {
      looking = true
      Task {
        await watch.look()
        looking = false
      }
    } label: {
      Text(t("server.again")).opacity(looking ? 0 : 1)
        .overlay { if looking { ProgressView().tint(Color.onInk) } }
    }
    .buttonStyle(PrimaryButton()).disabled(looking)
  }
}

/// Where the page can go by itself.
private enum Part { case top, problems }

private struct HeapArch: View {
  let real: Double
  let shown: Double
  let isLit: Bool
  let onGrains: (Int) -> Void
  var body: some View {
    HeapView(real, shown: shown, isLit: isLit, onGrains: onGrains)
      .frame(width: 190, height: 235)
      .frame(maxWidth: .infinity)
      .padding(.top, 66)
  }
}

private struct Details<Again: View>: View {
  let status: ServerStatus
  let again: Again
  @Environment(ServerWatch.self) private var watch
  @Environment(Library.self) private var library
  @Environment(\.words) private var words
  @State private var photos = 0.0
  @State private var grains = 0
  @State private var missing: ServerStatus.Service?
  /// What a photo of a phone takes, about.
  private let photo = 3_000_000

  var body: some View {
    let isAway = status.problems.contains(.filesUnavailable)
    head(isAway: isAway).padding(.horizontal, 12)
    let most = most
    // Someone may erase or add files on another device meanwhile.
    let added = min(Int(photos), most)
    HeapArch(
      real: status.share(), shown: status.share(adding: added * photo), isLit: !isAway
    ) { grains = $0 }
    if !isAway { trial(added, of: most).padding(.horizontal, 12).padding(.top, 22) }
    ProblemsCard().padding(.top, 28).id(Part.problems)
    RecoveryCard().padding(.top, watch.problems.isEmpty ? 28 : 14)
    services.padding(.top, 14)
    numbers.padding(.top, 14)
  }

  /// How many more photos the slider goes up to, in whole steps.
  private var most: Int {
    let fits = status.room / photo
    let step = step(for: fits)
    return fits / step * step
  }

  @ViewBuilder private func head(isAway: Bool) -> some View {
    let first = status.problems.first
    VStack(alignment: .leading, spacing: 0) {
      if isAway {
        Headline(t("server.issues.files_unavailable.title"), size: 34)
      } else {
        let line =
          first.map { t("server.issues.\($0.rawValue).title") }
          ?? t(watch.problems.isEmpty ? "server.fine" : "server.problems.line")
        Text(t("server.left", ["status": line]))
          .font(tupaFont(20, .bold, relativeTo: .title3))
          .fixedSize(horizontal: false, vertical: true)
        Text(large(words.bytes(status.room)))
          .lineLimit(1).minimumScaleFactor(0.5)
          .dynamicTypeSize(...DynamicTypeSize.xLarge)
          // The line of such large numbers is much taller than they are.
          .padding(.leading, -5).padding(.vertical, -13)
      }
      if let jobs = watch.recovery {
        let urgent = ["failed", "stale", "unreadable"]
        let results = [("backup", jobs.backup), ("drill", jobs.drill)]
        if let notice = results.first(where: { urgent.contains($0.1.state) })
          ?? results.first(where: { $0.1.state == "unknown" }) {
          FactRow(
            name: t("server.recovery.\(notice.0)"),
            value: t("server.recovery.\(notice.1.state)"))
            .padding(.top, TupaTokens.Space.md)
        }
      }
      ForEach(status.problems, id: \.self) { problem in
        VStack(alignment: .leading, spacing: 4) {
          if problem != first {
            Text(t("server.issues.\(problem.rawValue).title"))
              .font(tupaFont(20, .bold, relativeTo: .title3))
          }
          Text(t("server.issues.\(problem.rawValue).advice"))
        }
        .padding(.top, 10)
      }
      if isAway {
        again.padding(.top, 18)
      } else if let cost = status.cost {
        Text(
          t("server.\(cost.rawValue)", ["size": words.bytes(status.files.included ?? 0)])
        )
        .foregroundStyle(.muted).padding(.top, 6)
      }
    }
  }

  /// The number is what people came for. Its unit stands small beside it.
  private func large(_ size: String) -> AttributedString {
    var all = AttributedString()
    for part in size.split(
      omittingEmptySubsequences: true, whereSeparator: { $0.isWhitespace })
    {
      var piece = AttributedString(String(part))
      let isNumber = part.contains(where: \.isNumber)
      if !all.characters.isEmpty {
        var gap = AttributedString("\u{2009}")
        gap.font = tupaFont(36, .bold, relativeTo: .largeTitle)
        all += gap
      }
      piece.font = tupaFont(isNumber ? 104 : 38, .bold, relativeTo: .largeTitle)
      piece.tracking = isNumber ? -5 : -0.6
      all += piece
    }
    return all
  }

  private func after(_ added: Int) -> String {
    t("server.after", ["room": words.bytes(max(0, status.room - added * photo))])
  }

  /// Before anyone moves the slider it says how much fits, not "0 more".
  private func tried(_ added: Int) -> String {
    added > 0
      ? t("server.more", ["count": words.count(added)])
      : t("server.fits", ["count": words.count(status.room / photo)])
  }

  /// People try out how many more photos fit, and the heap in the arch shows it.
  @ViewBuilder private func trial(_ added: Int, of most: Int) -> some View {
    VStack(alignment: .leading, spacing: 14) {
      let total = status.account.used + status.room
      Text(
        grains == 0
          ? " "
          : t(
            "server.grain",
            [
              "size": words.bytes(total / grains),
              "count": words.count(Int((Double(grains) * status.share()).rounded())),
            ])
      )
      .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
      if most > 0 {
        VStack(alignment: .leading, spacing: 2) {
          Text(tried(added)).font(tupaFont(18, .semibold))
          Text(added > 0 ? after(added) : t("server.each", ["size": words.bytes(photo)]))
            .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
        }
        .monospacedDigit()
        .accessibilityHidden(true)
        // With a `step` of its own the slider would draw a mark for each of them.
        let step = Double(step(for: status.room / photo))
        Slider(
          value: Binding {
            photos
          } set: {
            photos = ($0 / step).rounded() * step
          },
          in: 0...Double(most)
        ) {
          Text(t("server.photosMore"))
        }
        .tint(.lit)
        .accessibilityValue(
          added > 0 ? "\(tried(added)), \(after(added))" : tried(added))
      }
    }
  }

  /// Those that this person let in, or that one can be.
  private var assistants: String {
    let names = library.overview?.assistants.map(\.name) ?? []
    return names.isEmpty ? t("server.canConnect") : names.joined(separator: ", ")
  }

  /// Who provides what. What is missing comes last.
  private var services: some View {
    VStack(alignment: .leading, spacing: 10) {
      CardTitle(t("server.connected"))
      ForEach(status.services.filter(\.on) + status.services.filter { !$0.on }) { service in
        SettingRow(
          Text(name(service)), detail: Text(t("server.about.\(service.id)")),
          icon: service.icon, lit: service.on, hasLongAction: !service.on
        ) {
          if service.on {
            // A model is named with its maker and path.
            let provider =
              service.id == "assistants"
              ? assistants
              : service.name?.split(separator: "/").last.map(String.init) ?? ""
            Text(provider).font(tupaFont(15, .semibold, relativeTo: .subheadline))
              .multilineTextAlignment(.trailing).frame(maxWidth: 104, alignment: .trailing)
          } else {
            Button(t("server.setUp")) { missing = service }.buttonStyle(SoftButton())
              .accessibilityLabel(t("server.setUpTitle", ["service": name(service)]))
          }
        }
      }
    }
    .card()
    .sheet(item: $missing) { SetUpSheet(service: name($0)) }
  }
  private func name(_ service: ServerStatus.Service) -> String {
    let key = "server.services.\(service.id)"
    let known = t(key)
    // A newer server may have more of them than this app has words for.
    return known == key ? service.name ?? service.id : known
  }

  private var numbers: some View {
    VStack(alignment: .leading, spacing: 12) {
      CardTitle(t("server.numbers"))
      let place = t("server.places.\(status.place)")
      FactRow(name: t("server.runs"), value: place.hasPrefix("server.") ? status.place : place)
      FactRow(
        name: t("server.yourFiles"),
        value: t(
          "server.used",
          ["used": words.bytes(status.account.used), "total": words.bytes(status.account.quota)]))
      FactRow(
        name: t("server.allFiles"),
        value: kept(status.files.bytes, status.files.name, status.files.included))
      if let bytes = status.records.bytes {
        FactRow(
          name: t("server.records"),
          value: kept(bytes, status.records.name, status.records.included))
      }
      if let disk = status.disk {
        FactRow(
          name: t("server.disk"),
          value: t(
            "server.free", ["free": words.bytes(disk.free), "total": words.bytes(disk.total)]))
      }
    }
    .card()
  }
  private func kept(_ size: Int, _ name: String?, _ included: Int?) -> String {
    let size = words.bytes(size)
    let first = name.map { t("server.keptIn", ["size": size, "name": $0]) } ?? size
    guard let included else { return first }
    return first + "\n" + t("server.included", ["size": words.bytes(included)])
  }
}

/// A server is looked after by an AI agent, so this hands over the words for it.
private struct SetUpSheet: View {
  let service: String
  @Environment(AccountStore.self) private var account

  var body: some View {
    let ask = t("server.ask", ["service": service, "address": account.server?.origin ?? ""])
    ScrollView {
      VStack(alignment: .leading, spacing: 16) {
        Text(t("server.setUpHow"))
        Text(ask).textSelection(.enabled)
          .frame(maxWidth: .infinity, alignment: .leading)
          .padding(18)
          .background(.field, in: .rect(cornerRadius: TupaTokens.Radius.field, style: .continuous))
        CopyButton(text: ask).buttonStyle(PrimaryButton())
      }
      .padding(.horizontal, 26).padding(.vertical, 14)
    }
    .scrollBounceBehavior(.basedOnSize)
    .scrolls(
      below: SheetTitle(t("server.setUpTitle", ["service": service]), close: t("common.close"))
    )
    .font(tupaFont(17)).foregroundStyle(.ink).tint(.ink)
    .presentationDetents([.medium, .large])
    .glassSheet()
  }
}

extension ServerStatus.Service {
  fileprivate var icon: TupaIcon {
    switch id {
    case "photos": .photo
    case "places": .pin
    case "weather": .weather
    case "landmarks": .arch
    case "rates": .coin
    case "flights": .plane
    case "pages": .receipt
    case "assistants": .talk
    default: .chip
    }
  }
}

private struct RecoveryCard: View {
  @Environment(ServerWatch.self) private var watch
  @Environment(\.accessibilityReduceMotion) private var reduce
  @State private var checking = false

  private func job(_ name: String, _ result: RecoveryStatus.Job?) -> some View {
    VStack(alignment: .leading) {
      let state = t("server.recovery.\(result?.state ?? "unreadable")")
      FactRow(
        name: t("server.recovery.\(name)"),
        value: result?.success.map { Date(timeIntervalSince1970: $0 / 1000).formatted() } ?? state)
      if result?.success != nil && result?.state != "verified" {
        Text(state).foregroundStyle(.muted)
      }
    }
  }

  var body: some View {
    VStack(alignment: .leading, spacing: TupaTokens.Space.md) {
      CardTitle(t("server.recovery.title"))
      job("backup", watch.recovery?.backup)
      job("drill", watch.recovery?.drill)
      Text(t("server.recovery.how")).foregroundStyle(.muted)
      Link(t("server.recovery.guide"), destination: URL(string: "https://github.com/Zhangdroid/tupa/blob/main/docs/operate/recovery.md")!)
      CardTitle(t("server.recovery.storage"))
      Button(t(checking ? "server.recovery.checking" : "server.recovery.check")) {
        checking = true
        Task {
          await watch.checkStorage()
          checking = false
        }
      }
      .buttonStyle(SoftButton()).disabled(checking)
      if watch.checkFailed { Text(t("server.recovery.unreadable")) }
      if let report = watch.report {
        Text(t(report.database && report.storage ? "server.recovery.good" : "server.recovery.bad"))
        Text(report.sampled == 0 ? t("server.recovery.empty") : t("server.recovery.sample", ["count": String(report.sampled), "failed": String(report.failed)]))
        let failed = report.services.filter { $0.state == "failed" }
        if !failed.isEmpty {
          FactRow(name: t("server.recovery.recent"), value: failed.map { t("server.services.\($0.id)") }.formatted(.list(type: .and)))
        }
        CopyButton(text: report.text(jobs: watch.recovery)).buttonStyle(SoftButton())
          .accessibilityLabel(t("server.recovery.copy"))
      }
    }
    .card()
    .animation(reduce ? nil : TupaTokens.Motion.morph, value: watch.report)
    .animation(reduce ? nil : TupaTokens.Motion.morph, value: watch.checkFailed)
  }
}
