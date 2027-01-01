package one.tupa.app

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.expandHorizontally
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.shrinkHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredHeight
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.abs
import kotlinx.coroutines.launch
import one.tupa.design.Headline
import one.tupa.design.OnPhoto
import one.tupa.design.PageStep
import one.tupa.design.PrimaryButton
import one.tupa.design.QuietButton
import one.tupa.design.RoundButton
import one.tupa.design.SceneCover
import one.tupa.design.Tupa
import one.tupa.design.TupaIcon
import one.tupa.design.TupaTokens
import one.tupa.design.arrives
import one.tupa.design.pageChange
import one.tupa.design.tupaText

/**
 * One of the first pages. [title] has its main words between asterisks, [scene] names its picture.
 * [example] is one real card of the app that people can try. It stands in the picture.
 */
class IntroPage(
  val title: String,
  val detail: String,
  val scene: String,
  val example: (@Composable () -> Unit)? = null,
)

/**
 * The first pages of an app, which lead into signing in. The last page and the sign-in are the same
 * in every app: [home] is their picture.
 */
@Composable
fun Onboarding(
  pages: List<IntroPage>,
  home: String = "tower",
  app: String = LocalSession.current.app.name,
) = OnPhoto {
  val session = LocalSession.current
  val t = LocalSpeech.current.t
  // Someone who has seen the pages and signs out only wants to sign in again.
  var signingIn by rememberSaveable { mutableStateOf(session.memory.read(SEEN) != null) }
  val all = pages + IntroPage(t("front.own.title"), t("front.own.body"), home)
  val pager = rememberPagerState { all.size }
  val scope = rememberCoroutineScope()
  val (back, deeper) = pageChange(PageStep.Back) to pageChange(PageStep.Deeper)

  fun signIn() {
    session.memory.write(SEEN, "1")
    signingIn = true
  }
  SystemBars(light = true)
  AnimatedContent(
    signingIn,
    Modifier.background(Tupa.colors.page),
    transitionSpec = { if (targetState) deeper else back },
    label = "front",
  ) { form ->
    if (form) {
      SignIn(home) {
        scope.launch { pager.scrollToPage(all.lastIndex) }
        signingIn = false
      }
    } else Pages(app, all, pager, ::signIn)
  }
}

@Composable
private fun Pages(app: String, pages: List<IntroPage>, pager: PagerState, onSignIn: () -> Unit) {
  val session = LocalSession.current
  val t = LocalSpeech.current.t
  val scope = rememberCoroutineScope()
  val calm = Tupa.reduceMotion
  val last = pager.targetPage == pages.lastIndex
  fun turn(to: Int) {
    scope.launch { if (calm) pager.scrollToPage(to) else pager.animateScrollToPage(to) }
  }
  BackHandler(pager.targetPage > 0) { turn(pager.targetPage - 1) }
  BoxWithConstraints(Modifier.fillMaxSize()) {
    val density = LocalDensity.current
    var foot by remember { mutableStateOf(0.dp) }
    var words by remember { mutableStateOf(0.dp) }
    val height = maxOf(maxWidth * 1.39f, (maxHeight - foot - words) / GROUND)
    val top = maxHeight - foot - words - height * GROUND
    pages.forEachIndexed { index, page ->
      SceneCover(
        page.scene,
        Modifier.fillMaxWidth()
          .requiredHeight(height)
          .align(Alignment.TopCenter)
          .offset(y = top)
          .graphicsLayer {
            // The next picture comes over the one before, and both give way to the finger a little.
            val away = index - pager.place
            alpha = if (words == 0.dp) 0f else (1 - away).coerceIn(0f, 1f)
            if (!calm) {
              scaleX = 1.12f
              scaleY = 1.12f
              translationX = away.coerceIn(-1f, 1f) * size.width * 0.06f
            }
          },
      )
    }
    HorizontalPager(pager, Modifier.fillMaxSize(), beyondViewportPageCount = pages.size) { index ->
      Column(
        Modifier.fillMaxSize()
          // Large text on a small phone needs more than one screen.
          .verticalScroll(rememberScrollState(), overscrollEffect = null)
          .heightIn(min = this@BoxWithConstraints.maxHeight)
          .statusBarsPadding()
          .padding(top = 56.dp, bottom = foot)
          .padding(horizontal = 24.dp),
        Arrangement.Bottom,
        Alignment.CenterHorizontally,
      ) {
        pages[index].example?.let {
          Box(Modifier.widthIn(max = 480.dp).passes(pager, index, 0.1f).padding(bottom = 20.dp)) { it() }
        }
        // The tallest page sets the height, so the picture and the buttons stay in place.
        Box(
          Modifier.widthIn(max = 480.dp)
            .fillMaxWidth()
            .onSizeChanged { words = with(density) { it.height.toDp() } }
            .arrives(1)
        ) {
          pages.forEachIndexed { other, page ->
            Column(
              if (other == index) Modifier else Modifier.alpha(0f).clearAndSetSemantics {},
              Arrangement.spacedBy(12.dp),
            ) {
              Headline(page.title, Modifier.passes(pager, index, 0f))
              Text(
                page.detail,
                Modifier.passes(pager, index, 0.16f),
                style = tupaText(18, color = Tupa.colors.muted),
              )
            }
          }
        }
      }
    }
    TopShade()
    Row(
      Modifier.fillMaxWidth().statusBarsPadding().height(56.dp).padding(start = 24.dp, end = 8.dp),
      Arrangement.SpaceBetween,
      Alignment.CenterVertically,
    ) {
      Text(app, style = tupaText(20, 700))
      // People who know Tupa from another device skip the rest.
      AnimatedVisibility(!last, enter = fadeIn(), exit = fadeOut()) {
        QuietButton(t("front.signIn"), onClick = onSignIn)
      }
    }
    Column(
      Modifier.align(Alignment.BottomCenter)
        .onSizeChanged { foot = with(density) { it.height.toDp() } }
        .background(Tupa.colors.page)
        .widthIn(max = 480.dp)
        .fillMaxWidth()
        .padding(horizontal = 24.dp)
        .navigationBarsPadding()
        .padding(top = 24.dp, bottom = 8.dp),
      Arrangement.spacedBy(24.dp),
    ) {
      Dots(pages.size, pager.targetPage)
      Column(Modifier.arrives(3), Arrangement.spacedBy(6.dp), Alignment.CenterHorizontally) {
        Row(Modifier.heightIn(min = 58.dp), verticalAlignment = Alignment.CenterVertically) {
          AnimatedVisibility(
            pager.targetPage > 0,
            enter = expandHorizontally() + fadeIn() + scaleIn(initialScale = 0.6f),
            exit = shrinkHorizontally() + fadeOut() + scaleOut(targetScale = 0.6f),
          ) {
            Row {
              RoundButton(
                TupaIcon.Left,
                t("common.back"),
                Modifier.background(Tupa.colors.field, CircleShape),
              ) { turn(pager.targetPage - 1) }
              Spacer(Modifier.width(10.dp))
            }
          }
          AnimatedContent(last, Modifier.weight(1f), transitionSpec = { fadeIn() togetherWith fadeOut() }, label = "lead") {
            PrimaryButton(t(if (it) "front.connect" else "front.next")) {
              if (it) onSignIn() else turn(pager.targetPage + 1)
            }
          }
        }
        // Only on the last page, where a server is asked for. Until then one button leads on.
        val shown = if (last) Modifier else Modifier.alpha(0f).clearAndSetSemantics {}
        QuietButton(t("front.samples"), shown, enabled = last) {
          // Whoever leaves the samples has seen these pages and wants to sign in.
          session.memory.write(SEEN, "1")
          session.openSamples(t.language)
        }
      }
    }
  }
}

/** The words and the clock at the top stay readable on a bright part of the picture. */
@Composable
internal fun TopShade() {
  val shade = Tupa.colors.page
  Box(
    Modifier.fillMaxWidth()
      .background(Brush.verticalGradient(listOf(shade.copy(alpha = 0.72f), shade.copy(alpha = 0f))))
      .statusBarsPadding()
      .height(96.dp)
  )
}

/** Where the finger is between the pages. */
private val PagerState.place: Float
  get() = currentPage + currentPageOffsetFraction

/** The words of the old page are gone before those of the new one can be read. */
@Composable
private fun Modifier.passes(pager: PagerState, page: Int, behind: Float): Modifier {
  val calm = Tupa.reduceMotion
  return graphicsLayer {
    val away = page - pager.place
    val hidden = (abs(away) / 0.56f).coerceAtMost(1f)
    alpha = 1 - hidden * hidden * (3 - 2 * hidden)
    if (!calm) translationX = away * behind * size.width
  }
}

@Composable
private fun Dots(count: Int, at: Int) {
  Row(Modifier.clearAndSetSemantics {}, Arrangement.spacedBy(7.dp)) {
    for (index in 0 until count) {
      val width: Dp by animateDpAsState(if (index == at) 22.dp else 7.dp, TupaTokens.Motion.morph(), label = "")
      val ink = Tupa.colors.ink
      Box(
        Modifier.width(width)
          .height(7.dp)
          .background(if (index == at) ink else ink.copy(alpha = 0.25f), CircleShape)
      )
    }
  }
}

private const val SEEN = "tupa.onboarded"
