import HomeCore
import SwiftUI
import TupaTokens
import TupaUI

/// What broke in the apps and the server, the last one first. Nothing stands here while nothing did.
struct ProblemsCard: View {
  @Environment(ServerWatch.self) private var watch
  @Environment(\.words) private var words

  var body: some View {
    if !watch.problems.isEmpty {
      VStack(alignment: .leading, spacing: 10) {
        CardTitle(t("server.problems.title"))
        Text(t("server.problems.about"))
          .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
          .fixedSize(horizontal: false, vertical: true)
        ForEach(watch.problems) { problem in
          Fold(
            Text(words.title(problem)), summary: Text(words.detail(problem)), icon: icon(problem)
          ) {
            Report(problem: problem)
          }
          .transition(.opacity)
        }
      }
      .card()
      .transition(.opacity)
    }
  }

  private func icon(_ problem: Problem) -> TupaIcon {
    switch problem.report.platform {
    case "web": .computer
    case "server": .server
    default: .phone
    }
  }
}

/// All that would be sent, before anything is.
private struct Report: View {
  let problem: Problem
  @Environment(ServerWatch.self) private var watch
  @Environment(\.openURL) private var openURL
  @State private var busy = false

  var body: some View {
    Text(problem.text)
      .font(.system(.footnote, design: .monospaced)).textSelection(.enabled)
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(16)
      .background(.field, in: .rect(cornerRadius: TupaTokens.Radius.field, style: .continuous))
    Text(t("server.problems.sendHow"))
      .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
      .fixedSize(horizontal: false, vertical: true)
    Button(t("server.problems.send")) { openURL(problem.address) }.buttonStyle(PrimaryButton())
    // Long words, or large ones, go below each other.
    ViewThatFits(in: .horizontal) {
      HStack(spacing: 0) {
        copy
        Spacer(minLength: 16)
        forget
      }
      VStack(alignment: .leading, spacing: 4) {
        copy
        forget
      }
    }
  }

  private var copy: some View { CopyButton(text: problem.text).buttonStyle(SoftButton()) }
  private var forget: some View {
    Button(t("server.problems.forget")) {
      busy = true
      Task {
        await watch.forget(problem)
        busy = false
      }
    }
    .buttonStyle(QuietButton()).disabled(busy).opacity(busy ? 0.4 : 1)
  }
}

/// A quiet line below the headline, only while an app or the server broke lately. On the web it is at
/// the end of the page, which here lies behind the plus and below a list that goes on and on. What
/// needs someone at once gets a card instead, see `ServerNotice`.
struct ProblemsLine: View {
  @Environment(ServerWatch.self) private var watch
  @State private var isOpen = false

  private var isShown: Bool { !watch.problems.isEmpty && watch.status?.problems.isEmpty == true }

  var body: some View {
    ZStack {
      if isShown {
        Button {
          isOpen = true
        } label: {
          HStack(spacing: 8) {
            Text(t("server.problems.line"))
            TupaIconView(.right).frame(width: 16, height: 16)
          }
          .foregroundStyle(.muted)
        }
        .buttonStyle(QuietButton())
        .transition(.opacity)
      }
    }
    .animation(TupaTokens.Motion.morph, value: isShown)
    // Outside of the line, because taking the last one off the list takes the line away too.
    .sheet(isPresented: $isOpen) { ServerSheet() }
  }
}
